from typing import List, Optional
from fastapi import APIRouter, Query
from app.schemas import BookResponse, BookSearchResponse
from app.services import book_service, library_api_service

router = APIRouter()

@router.get("/schools")
async def get_schools():
  return library_api_service.load_schools()


@router.get("", response_model=BookSearchResponse)
async def search_books(
  q: str = Query(..., description="검색어"),
  ddc: Optional[str] = Query(None, description="십진분류법 기호(선택 사항)"),
  neis_code: Optional[str] = Query(None, description="학교 코드(선택 사항)"),
):
  """"
  read365 외부 API로 실시간 검색
  예: /api/books?q=코스모스&ddc=4
  """
  return await library_api_service.search_books(keyword=q, ddc=ddc, neis_code=neis_code)


@router.get("/all", response_model=List[BookResponse])
async def get_all_books():
  """
  로컬 CSV 전체를 그대로 JSON으로 반환
  예: /api/books/all
  """
  return book_service.search_books(q=None)