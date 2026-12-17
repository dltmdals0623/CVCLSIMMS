document.addEventListener('DOMContentLoaded', () => {
    // --------------------------------------------------------
    // 1. DOM 엘리먼트 초기화
    // --------------------------------------------------------
    const $video = document.getElementById('video');
    const $canvas = document.getElementById('canvas');
    const $photo = document.getElementById('photo');

    const $searchPage = document.getElementById('searchPage');
    const $settingsPage = document.getElementById('settingsPage');
    const $cameraPage = document.getElementById('cameraPage');

    const $searchInput = document.getElementById('searchInput');
    const $searchBtn = document.getElementById('searchBtn');
    const $imageSearchContainer = document.getElementById('imageSearchContainer');
    const $searchResultMessage = document.getElementById('searchResultMessage');

    const $ddcSelect = document.getElementById('ddcSelect');
    const $sortBySelect = document.getElementById('sortBySelect');
    const $sortOrderToggle = document.getElementById('sortOrderToggle');

    const $startCameraBtn = document.getElementById('startCameraBtn');
    const $settingsBtn = document.getElementById('settingsBtn');
    const $backBtn = document.getElementById('backBtn');
    const $closeCameraBtn = document.getElementById('closeCameraBtn');
    const $captureBtn = document.getElementById('captureBtn');
    const $retryBtn = document.getElementById('retryBtn');

    const $bookList = document.getElementById('bookList');
    let currentBooks = [];
    let targetBook = null;
    let currentQuery = '';

    // 초기 상태 셋팅
    stopCamera();
    $cameraPage.style.display = 'none';
    $imageSearchContainer.style.display = 'block'; // 이미지 검색 영역 보이기

    const API_BASE_URL = 'http://localhost:8000';

    // --------------------------------------------------------
    // 2. 화면 전환 이벤트
    // --------------------------------------------------------
    $settingsBtn.addEventListener('click', () => {
        $searchPage.classList.remove('active');
        $searchPage.style.display = 'none';
        $settingsPage.classList.add('active');
        $settingsPage.style.display = 'block';
        $settingsBtn.style.display = 'none';
    });

    $backBtn.addEventListener('click', () => {
        $settingsPage.classList.remove('active');
        $settingsPage.style.display = 'none';
        $searchPage.classList.add('active');
        $searchPage.style.display = 'block';
        $settingsBtn.style.display = 'flex';
    });

    // --------------------------------------------------------
    // 3. 필터/정렬 토글 로직
    // --------------------------------------------------------
    $sortOrderToggle.addEventListener('click', () => {
        const currentOrder = $sortOrderToggle.getAttribute('data-order');
        if (currentOrder === 'asc') {
            $sortOrderToggle.setAttribute('data-order', 'desc');
            $sortOrderToggle.textContent = '내림차순 ▼';
        } else {
            $sortOrderToggle.setAttribute('data-order', 'asc');
            $sortOrderToggle.textContent = '오름차순 ▲';
        }
        renderBooks();
    });

    $ddcSelect.addEventListener('change', () => {
        if ($searchInput.value.trim()) {
            executeSearch();
        }
    });

    $sortBySelect.addEventListener('change', () => {
        renderBooks();
    });

    // --------------------------------------------------------
    // 4. 텍스트 도서 검색 기능 (백엔드 연동)
    // --------------------------------------------------------
    async function executeSearch() {
        const query = $searchInput.value.trim();
        const ddc = $ddcSelect.value;

        currentQuery = query.replace(/\s+/g, '').toLowerCase();

        if (!query) {
            alert('검색어를 입력해주세요.');
            return;
        }

        const oldImage = document.getElementById('scanResultImage');
        if (oldImage) oldImage.remove();

        $searchResultMessage.textContent = '검색 중입니다...';
        $bookList.innerHTML = '';

        try {
            const params = new URLSearchParams({ q: query });
            if (ddc !== "") { params.append('ddc', ddc); }

            const response = await fetch(`${API_BASE_URL}/api/books?${params.toString()}`);
            if (!response.ok) throw new Error('서버 응답 오류');

            const data = await response.json();

            if (data.total_count > 0) {
                $searchResultMessage.textContent = `총 ${data.total_count}권의 도서가 검색되었습니다.`;

                // API 검색 순서(정확도)를 보존하기 위해 originalIndex를 부여합니다.
                currentBooks = data.books.map((book, index) => ({
                    ...book,
                    originalIndex: index
                }));

                renderBooks();
            } else {
                currentBooks = [];
                $searchResultMessage.textContent = '검색 결과가 없습니다.';
            }
        } catch (error) {
            console.error('검색 오류:', error);
            $searchResultMessage.textContent = '검색 중 오류가 발생했습니다.';
        }
    }

    $searchBtn.addEventListener('click', executeSearch);
    $searchInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') executeSearch();
    });

    // --------------------------------------------------------
    // 5. 도서 목록 정렬 및 렌더링 함수
    // --------------------------------------------------------
    function renderBooks() {
        if (!$bookList) return;
        $bookList.innerHTML = '';

        if (!currentBooks || currentBooks.length === 0) return;

        const sortBy = $sortBySelect.value;
        const isAsc = $sortOrderToggle.getAttribute('data-order') === 'asc';

        const sortedBooks = [...currentBooks].sort((a, b) => {
            let comparison = 0;

            // 1. 1순위 기준 정렬
            if (sortBy === 'accuracy') {
                const diffA = getMinDifference(a, currentQuery);
                const diffB = getMinDifference(b, currentQuery);
                comparison = diffA - diffB;
            } else if (sortBy === 'title') {
                comparison = (a.title || '').localeCompare(b.title || '', 'ko', { numeric: true });
            } else if (sortBy === 'author') {
                comparison = (a.author || '').localeCompare(b.author || '', 'ko', { numeric: true });
            } else if (sortBy === 'ddc') {
                const callA = a.callNo || a.call_no || a.classNo || '';
                const callB = b.callNo || b.call_no || b.classNo || '';
                comparison = compareCallNumbers(callA, callB);
            }

            // 2. 2순위 (공통): 1순위 값이 완전히 같을 때(comparison === 0) 세부 청구기호로 비교
            // 단, 이미 ddc로 정렬한 경우는 다시 계산할 필요가 없으므로 제외
            if (comparison === 0 && sortBy !== 'ddc') {
                const callA = a.callNo || a.call_no || a.classNo || '';
                const callB = b.callNo || b.call_no || b.classNo || '';
                comparison = compareCallNumbers(callA, callB);
            }

            return isAsc ? comparison : -comparison;
        });

        // 화면 카드 그리기
        sortedBooks.forEach(book => {
            const card = document.createElement('div');
            card.className = 'book-card';

            const coverSrc = book.coverUrl || book.cover || book.cover_url || 'https://via.placeholder.com/56x80?text=No+Image';

            card.innerHTML = `
            <img src="${coverSrc}" alt="${book.title || '도서'}" class="book-cover" onerror="this.src='https://via.placeholder.com/56x80?text=No+Image'" />
            <div class="book-info">
                <h3 class="book-title" title="${book.title || ''}">${book.title || '제목 없음'}</h3>
                <p class="book-author">저자: ${book.author || '저자 미상'}</p>
                <p class="book-publisher">출판사: ${book.publisher || book.pub || '정보 없음'}</p>
            <p class="book-callno"> ${book.callNo || book.call_no || '기호 없음'}</p>
            </div>
            <div class="card-actions">
                <button type="button" class="card-locate-btn" aria-label="서가 위치 찾기">
                    <svg viewBox="0 0 24 24">
                        <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                        <circle cx="12" cy="10" r="3" />
                    </svg>
                    <span>서가 위치</span>
                </button>
                <button type="button" class="card-camera-btn" aria-label="카메라로 찾기">
                    <svg viewBox="0 0 24 24">
                        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                        <circle cx="12" cy="13" r="4" />
                    </svg>
                    <span>카메라로 찾기</span>
                </button>
            </div>
        `;

            card.querySelector('.card-locate-btn').addEventListener('click', () => {
                openShelfModal(book.callNo || book.call_no || '');
            });

            card.querySelector('.card-camera-btn').addEventListener('click', () => {
                targetBook = {
                    title: book.title || '',
                    author: book.author || '',
                    publisher: book.publisher || book.pub || '',
                    callNo: book.callNo || book.call_no || '',
                    regNo: book.regNo || book.reg_no || ''
                };
                openCameraFullscreen();
            });

            $bookList.appendChild(card);
        });
    }

    // --------------------------------------------------------
    // 6. 카메라 제어 (비율 및 해상도 최적화)
    // --------------------------------------------------------
    function stopCamera() {
        if ($video.srcObject) {
            $video.srcObject.getTracks().forEach(track => track.stop());
            $video.srcObject = null;
        }
    }

    async function connectCamera() {
        stopCamera();

        try {
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: 'environment' },
                    width: { ideal: 4320 },
                    height: { ideal: 3240 },
                    aspectRatio: { exact: 4 / 3 }
                },
                audio: false,
            });

            $video.srcObject = stream;
            $video.style.display = 'block';
            $photo.style.display = 'none';
            $captureBtn.style.display = 'block';
            $retryBtn.style.display = 'none';

        } catch (error) {
            console.error('카메라 연동 실패:', error);
            alert('카메라 접근 권한이 필요하거나 기기에서 카메라를 지원하지 않습니다.');
        }
    }


    function openCameraFullscreen() {
        $cameraPage.style.display = 'flex'; // 가운데 정렬을 위해 flex 유지
        connectCamera();
    }

    function closeCameraFullscreen() {
        $cameraPage.style.display = 'none';
        stopCamera();
    }

    $startCameraBtn.addEventListener('click', () => {
        targetBook = null;
        openCameraFullscreen();
    });
    $closeCameraBtn.addEventListener('click', closeCameraFullscreen);
    $retryBtn.addEventListener('click', connectCamera);

    // 화면 회전 시 카메라 해상도 재계산
    window.addEventListener('orientationchange', () => {
        if ($cameraPage.style.display === 'flex' || $cameraPage.style.display === 'block') {
            setTimeout(connectCamera, 300);
        }
    });

    // --------------------------------------------------------
    // 7. 이미지 캡처 및 서버 전송 기능 (/api/scan)
    // --------------------------------------------------------
    async function handleCapture() {
        const context = $canvas.getContext('2d');
        if (!context || !$video.videoWidth || !$video.videoHeight) return;

        // 실제 비디오 스트림의 원본 픽셀 해상도를 캔버스 크기로 설정
        $canvas.width = $video.videoWidth;
        $canvas.height = $video.videoHeight;

        // 비디오 프레임 그리기
        context.drawImage($video, 0, 0, $canvas.width, $canvas.height);

        // 이미지 변환 (JPG 포맷으로 용량/속도 최적화)
        const dataUrl = $canvas.toDataURL('image/jpeg', 0.8);
        $photo.src = dataUrl;

        $video.style.display = 'none';
        $photo.style.display = 'block';
        $captureBtn.style.display = 'none';
        $retryBtn.style.display = 'block';

        stopCamera();
        closeCameraFullscreen(); // 촬영 완료 후 카메라 창 닫기

        await uploadScannedImage(dataUrl);
    }

    $captureBtn.addEventListener('click', handleCapture);

    function showScanResult(message, imageUrl) {
        $searchResultMessage.textContent = message;
        const old = document.getElementById('scanResultImage');
        if (old) old.remove();
        if (imageUrl) {
            const img = document.createElement('img');
            img.id = 'scanResultImage';
            img.src = `${API_BASE_URL}${imageUrl}`;
            img.alt = '스캔 결과';
            img.style.cssText = 'display:block;max-width:100%;margin-top:12px;border-radius:8px;';
            $searchResultMessage.after(img);
        }
    }

    async function uploadScannedImage(dataUrl) {
        showScanResult('이미지를 분석하는 중입니다...', null);
        try {
            const response = await fetch(dataUrl);
            const blob = await response.blob();

            const formData = new FormData();
            formData.append('file', blob, 'scan_image.jpg');

            if (targetBook) {
                formData.append('title', targetBook.title);
                formData.append('author', targetBook.author);
                formData.append('publisher', targetBook.publisher);
                formData.append('call_no', targetBook.callNo);
                formData.append('reg_no', targetBook.regNo);
            }

            const apiResponse = await fetch(`${API_BASE_URL}/api/scan`, { method: 'POST', body: formData });
            if (!apiResponse.ok) throw new Error(`서버 응답 오류: ${apiResponse.status}`);

            const data = await apiResponse.json();
            console.log('스캔 결과:', data);

            if (data.found && data.book_info) {
                showScanResult(`찾은 도서: ${data.book_info.title} (${data.book_info.author || '저자 미상'})`, data.image_url);
            } else {
                showScanResult(data.message || '이미지에서 도서를 인식하지 못했습니다.', data.image_url);
            }
        } catch (error) {
            console.error('이미지 업로드/분석 오류:', error);
            showScanResult('스캔 처리 중 오류가 발생했습니다.', null);
        }
    }

    // 하단바 안내 팝업
    document.querySelectorAll('[data-dialog]').forEach(btn => {
        btn.addEventListener('click', () => {
            document.getElementById(btn.dataset.dialog).showModal();
        });
    });

    document.querySelectorAll('.info-dialog').forEach(dialog => {
        dialog.querySelector('.dialog-close').addEventListener('click', () => dialog.close());
        dialog.addEventListener('click', (e) => {
            if (e.target === dialog) dialog.close(); // 바깥 영역 클릭 시 닫기
        });
    });


    // --------------------------------------------------------
    // 서가 위치 모달
    // --------------------------------------------------------
    const DDC_GROUPS = {
        0: { name: '총류', color: '#6CB329' },
        1: { name: '철학', color: '#BDBBB8' },
        2: { name: '종교', color: '#E487E0' },
        3: { name: '사회과학', color: '#EED476' },
        4: { name: '자연과학', color: '#66966F' },
        5: { name: '기술과학', color: '#4E8FE9' },
        6: { name: '예술', color: '#9A7B78' },
        7: { name: '언어', color: '#97D977' },
        8: { name: '문학', color: '#E3A769' },
        9: { name: '역사', color: '#4B7DF1' }
    };

    // [x, y, w, h, 분류(0~9), border-radius] — 기준 캔버스 1024 x 815
    const SHELVES = [
        // 상단 가로줄
        [154, 163, 112, 28, 2, '0 0 5px 5px'],
        [272, 163, 111, 28, 1, '0 0 5px 5px'],
        [389, 163, 111, 28, 1, '0 0 5px 5px'],
        [506, 163, 111, 28, 1, '0 0 5px 5px'],
        [624, 163, 111, 28, 3, '0 0 5px 5px'],
        [741, 163, 111, 28, 3, '0 0 5px 5px'],
        // 우측 세로줄
        [860, 197, 27, 111, 3, '5px 0 0 5px'],
        [860, 314, 27, 111, 3, '5px 0 0 5px'],
        [860, 432, 27, 110, 4, '5px 0 0 5px'],
        [860, 549, 27, 110, 4, '5px 0 0 5px'],
        [860, 666, 27, 111, 4, '5px 0 0 5px'],
        // 좌측 세로줄
        [120, 258, 28, 111, 2, '0 5px 5px 0'],
        [120, 376, 28, 111, 0, '0 5px 5px 0'],
        [120, 493, 28, 111, 0, '0 5px 5px 0'],
        // 1열: 역사 | 문학
        ...[258, 376, 493].flatMap(y => [
            [215, y, 28, 111, 9, '5px 0 0 5px'],
            [243, y, 28, 111, 8, '0 5px 5px 0']
        ]),
        // 2~4열: 문학
        ...[338, 461, 584].flatMap(x => [258, 376, 493].map(y => [x, y, 56, 111, 8, '5px'])),
        // 5열: 예술/언어 | 기술과학
        [706, 258, 29, 111, 6, '5px 0 0 5px'],
        [706, 376, 29, 111, 6, '5px 0 0 5px'],
        [706, 493, 29, 111, 7, '5px 0 0 5px'],
        ...[258, 376, 493].map(y => [735, y, 28, 111, 5, '0 5px 5px 0'])
    ];

    const MAP_W = 1024, MAP_Y0 = 95, MAP_H = 720; // 위쪽 빈 영역(95px)을 잘라낸 캔버스
    const pctX = (v) => `${(v / MAP_W * 100).toFixed(3)}%`;
    const pctY = (v) => `${((v - MAP_Y0) / MAP_H * 100).toFixed(3)}%`;
    const pctW = (v) => `${(v / MAP_W * 100).toFixed(3)}%`;
    const pctH = (v) => `${(v / MAP_H * 100).toFixed(3)}%`;



    const $shelfModal = document.createElement('div');
    $shelfModal.className = 'shelf-modal';
    $shelfModal.innerHTML = `
        <div class="shelf-modal-panel" role="dialog" aria-modal="true" aria-label="서가 위치">
            <button type="button" class="shelf-modal-close" aria-label="닫기">✕</button>
            <h2 class="shelf-modal-title"><span>도서관 배치도</span></h2>
            <div class="shelf-map"></div>
            <p class="shelf-modal-caption"></p>
        </div>`;
    document.body.appendChild($shelfModal);

    const $shelfMap = $shelfModal.querySelector('.shelf-map');
    const $shelfCaption = $shelfModal.querySelector('.shelf-modal-caption');

    SHELVES.forEach(([x, y, w, h, group, radius]) => {
        const el = document.createElement('div');
        el.className = 'shelf';
        el.dataset.group = group;
        el.style.cssText = `left:${pctX(x)};top:${pctY(y)};width:${pctW(w)};height:${pctH(h)};background:${DDC_GROUPS[group].color};border-radius:${radius};`;
        $shelfMap.appendChild(el);
    });

    $shelfMap.insertAdjacentHTML('beforeend', `
        <div class="shelf-desk" style="left:${pctX(338)};top:${pctY(667)};width:${pctW(398)};height:${pctH(113)};">안내 데스크</div>
        <div class="shelf-exit" style="left:${pctX(755)};top:${pctY(715)};width:${pctW(80)};">
            <i></i><span>출입구</span>
        </div>`);


    function getDdcGroup(callNo) {
        const m = String(callNo || '').match(/\d{3}/);
        return m ? Number(m[0][0]) : null;
    }

    function openShelfModal(callNo) {
        const group = getDdcGroup(callNo);
        $shelfMap.querySelectorAll('.shelf').forEach(el => {
            el.classList.toggle('dim', group === null || Number(el.dataset.group) !== group);
        });
        $shelfCaption.textContent = group === null
            ? '청구기호에서 분류를 확인할 수 없습니다.'
            : `${DDC_GROUPS[group].name} (${group}00번대) · ${callNo}`;
        $shelfModal.classList.add('open');
    }

    function closeShelfModal() {
        $shelfModal.classList.remove('open');
    }

    $shelfModal.querySelector('.shelf-modal-close').addEventListener('click', closeShelfModal);
    $shelfModal.addEventListener('click', (e) => {
        if (e.target === $shelfModal) closeShelfModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeShelfModal();
    });

});




function compareCallNumbers(callNoA, callNoB) {
    const parseInfo = (str) => {
        const s = String(str || '').toLowerCase();

        // v.N 또는 vN 형태에서 숫자 추출 (권차)
        const vMatch = s.match(/v\.?\s*(\d+)/);
        // c.N 또는 cN 형태에서 숫자 추출 (복본)
        const cMatch = s.match(/c\.?\s*(\d+)/);

        // v.n 및 c.n 표기를 제거한 기본 청구기호 추출
        const base = s.replace(/v\.?\s*\d+/g, '').replace(/c\.?\s*\d+/g, '').trim();

        return {
            base: base,
            v: vMatch ? parseInt(vMatch[1], 10) : 0,
            c: cMatch ? parseInt(cMatch[1], 10) : 0
        };
    };

    const a = parseInfo(callNoA);
    const b = parseInfo(callNoB);

    // 1차 비교: 기본 청구기호/분류기호 (예: 813.6 세68)
    const baseCompare = a.base.localeCompare(b.base, 'ko', { numeric: true });
    if (baseCompare !== 0) return baseCompare;

    // 2차 비교: 권차 수치 비교 (v.1 < v.2 < v.10)
    if (a.v !== b.v) return a.v - b.v;

    // 3차 비교: 복본 수치 비교 (c.1 < c.2 < c.10)
    return a.c - b.c;
}

function getEditDistance(a, b) {
    if (!a) return b.length;
    if (!b) return a.length;
    const matrix = [];
    for (let i = 0; i <= b.length; i++) matrix[i] = [i];
    for (let j = 0; j <= a.length; j++) matrix[0][j] = j;
    for (let i = 1; i <= b.length; i++) {
        for (let j = 1; j <= a.length; j++) {
            if (b.charAt(i - 1) === a.charAt(j - 1)) {
                matrix[i][j] = matrix[i - 1][j - 1];
            } else {
                matrix[i][j] = Math.min(
                    matrix[i - 1][j - 1] + 1, // 삭제
                    matrix[i][j - 1] + 1,     // 삽입
                    matrix[i - 1][j] + 1      // 대체
                );
            }
        }
    }
    return matrix[b.length][a.length];
}

// 제목, 저자, 출판사 중 검색어와 가장 차이가 적은(가까운) 값을 반환
function getMinDifference(book, query) {
    if (!query) return 0;

    // 대상 문자열들도 띄어쓰기를 제거하고 소문자로 변환하여 비교
    const t = String(book.title || '').replace(/\s+/g, '').toLowerCase();
    const a = String(book.author || '').replace(/\s+/g, '').toLowerCase();
    const p = String(book.publisher || book.pub || '').replace(/\s+/g, '').toLowerCase();

    return Math.min(
        getEditDistance(t, query),
        getEditDistance(a, query),
        getEditDistance(p, query)
    );
}
