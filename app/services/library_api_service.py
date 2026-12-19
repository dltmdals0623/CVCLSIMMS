import asyncio
import httpx
import math
import json
from app.config import (
    LIBRARY_API_BASE_URL,
    LIBRARY_NEIS_CODE,
    LIBRARY_PROV_CODE,
    LIBRARY_SCHOOL_NAME,
    SCHOOLS_PATH,
)

def load_schools() -> list[dict]:
    try:
        return json.loads(SCHOOLS_PATH.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return [{"name": LIBRARY_SCHOOL_NAME, "prov_code": LIBRARY_PROV_CODE, "neis_code": LIBRARY_NEIS_CODE}]

def find_school(neis_code: str | None) -> dict:
    schools = load_schools()
    for s in schools:
        if s["neis_code"] == neis_code:
            return s
    return schools[0]

async def search_books(keyword: str, ddc: str = None, neis_code: str = None, target_count: int = 1000) -> dict:
    school = find_school(neis_code)
    display_limit = 50
    max_pages = math.ceil(target_count / display_limit)
    sem = asyncio.Semaphore(5)  # 동시 요청 수 제한

    async def fetch_page(client, page):
        payload = {
            "searchKeyword": keyword,
            "page": page,
            "display": display_limit,
            "neisCode": [school["neis_code"]],
            "provCode": school["prov_code"],
            "schoolName": school["name"],
            "coverYn": "N",
            "facet": "Y",
        }
        async with sem:
            try:
                return await client.post(f"{LIBRARY_API_BASE_URL}/search", json=payload)
            except httpx.HTTPError as e:
                print(f"페이지 {page} 요청 실패: {e!r}")
                return None

    async with httpx.AsyncClient(timeout=httpx.Timeout(30.0, connect=10.0)) as client:
        responses = await asyncio.gather(*[fetch_page(client, p) for p in range(1, max_pages + 1)])

        raw_book_list = []
        for res in responses:
            if res is not None and res.status_code == 200:
                data = res.json()
                raw_book_list.extend(data.get("data", {}).get("bookList", []))

        keyword_no_space = keyword.replace(" ", "").lower()
        
        def is_match(val):
            return val and keyword_no_space in str(val).replace(" ", "").lower()

        book_list = [
            b for b in raw_book_list
            if is_match(b.get("title")) or is_match(b.get("author")) or is_match(b.get("publisher"))
        ]

        # 4. 2차 필터링: DDC 분류 조건
        if ddc:
            book_list = [
                b for b in book_list
                if b.get("classNo") and str(b.get("classNo")).startswith(str(ddc))
            ]

        # 5. 각 도서별 상태(대출 여부 등) 개별 조회
        states = await asyncio.gather(
            *[
                _fetch_book_state(client, b["bookKey"], b["neisCode"], b["provCode"])
                for b in book_list
            ]
        )

    merged_books = [{**book, **state} for book, state in zip(book_list, states)]

    return {
        "total_count": len(merged_books),
        "books": merged_books,
    }

async def _fetch_book_state(
  client: httpx.AsyncClient, book_key: str, neis_code: str, prov_code: str
) -> dict:
  """
  책 1권의 실시간 상태(대출중 여부, 표지 URL 등) 조회
  실패해도 검색 전체가 죽지 않도록 빈 dict로 처리
  """
  try:
    response = await client.get(
      f"{LIBRARY_API_BASE_URL}/search/book/state",
      params={"bookKey": book_key, "neisCode": neis_code, "provCode": prov_code},
    )
    response.raise_for_status()
    data = response.json()
    return data.get("data", data)
  except httpx.HTTPError:
    return {}