document.addEventListener('DOMContentLoaded', () => {
    // 페이지 전체 스켈레톤 제거 (폰트 로딩 + 최소 표시 시간 보장)
    const $pageSkeleton = document.getElementById('pageSkeleton');
    const skeletonStart = Date.now();
    const MIN_SKELETON_MS = 600;

    function hidePageSkeleton() {
        const wait = Math.max(0, MIN_SKELETON_MS - (Date.now() - skeletonStart));
        setTimeout(() => {
            $pageSkeleton.classList.add('hide');
            setTimeout(() => $pageSkeleton.remove(), 300);
        }, wait);
    }

    const fontsReady = document.fonts ? document.fonts.ready : Promise.resolve();
    const pageLoaded = document.readyState === 'complete'
        ? Promise.resolve()
        : new Promise(resolve => window.addEventListener('load', resolve, { once: true }));

    Promise.all([fontsReady, pageLoaded]).then(hidePageSkeleton);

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

    const $settingsBtn = document.getElementById('settingsBtn');
    const $backBtn = document.getElementById('backBtn');
    const $closeCameraBtn = document.getElementById('closeCameraBtn');
    const $captureBtn = document.getElementById('captureBtn');
    const $retryBtn = document.getElementById('retryBtn');
    const $captureBar = document.getElementById('captureBar');
    const $confirmBtn = document.getElementById('confirmBtn');
    const $bookList = document.getElementById('bookList');
    let pendingDataUrl = null;
    let currentBooks = [];
    let targetBook = null;
    let currentQuery = '';
    let imageCapture = null;
    let capturing = false;
    let scanPortrait = false;

    const $schoolSelect = document.getElementById('schoolSelect');
    let currentSchoolCode = localStorage.getItem('schoolCode') || '';

    const API_BASE_URL = window.location.origin;
    // const API_BASE_URL = 'http://127.0.0.1:8000'

    async function loadSchools() {
        try {
            const res = await fetch(`${API_BASE_URL}/api/books/schools`);
            if (!res.ok) throw new Error('학교 목록 오류');
            const schools = await res.json();
            $schoolSelect.innerHTML = '';
            schools.forEach((s) => {
                const opt = document.createElement('option');
                opt.value = s.neis_code;
                opt.textContent = s.name;
                $schoolSelect.appendChild(opt);
            });
            if (!schools.some((s) => s.neis_code === currentSchoolCode)) {
                currentSchoolCode = schools[0].neis_code;
            }
            $schoolSelect.value = currentSchoolCode;
            localStorage.setItem('schoolCode', currentSchoolCode);

        } catch (e) {
            console.error(e);
        }
    }

    $schoolSelect.addEventListener('change', () => {
        currentSchoolCode = $schoolSelect.value;
        localStorage.setItem('schoolCode', currentSchoolCode);
        currentBooks = [];
        $bookList.innerHTML = '';
        $searchResultMessage.textContent = '';
    });


    // 기능 감지: Chrome(안드로이드/데스크톱)은 true, iOS Safari는 false
    const CAN_TAKE_PHOTO = typeof window.ImageCapture === 'function'
        && typeof window.ImageCapture.prototype.takePhoto === 'function';

    // iOS 캔버스 한계(약 16.7MP, 한 변 4096)를 지키기 위한 판별
    const IS_IOS = /iP(hone|ad|od)/.test(navigator.userAgent)
        || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const MAX_CANVAS_AREA = IS_IOS ? 16000000 : 48000000;
    const MAX_CANVAS_SIDE = IS_IOS ? 4096 : 8192;

    function fitSize(w, h) {
        const s = Math.min(1, MAX_CANVAS_SIDE / Math.max(w, h), Math.sqrt(MAX_CANVAS_AREA / (w * h)));
        return { w: Math.floor(w * s), h: Math.floor(h * s) };
    }


    // 초기 상태 셋팅
    stopCamera();
    $cameraPage.style.display = 'none';
    $imageSearchContainer.style.display = 'block'; // 이미지 검색 영역 보이기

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

    document.querySelector('.top-bar-logo-link').addEventListener('click', (e) => {
        e.preventDefault();
        location.reload();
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
    function showSkeleton(count = 4) {
        $bookList.innerHTML = Array.from({ length: count }, () => `
            <div class="book-card skeleton-card">
                <div class="skeleton book-cover-sk"></div>
                <div class="book-info">
                    <div class="skeleton sk-line" style="width:70%"></div>
                    <div class="skeleton sk-line" style="width:45%"></div>
                    <div class="skeleton sk-line" style="width:55%"></div>
                </div>
            </div>`).join('');
    }

    // --------------------------------------------------------
    // 텍스트 도서 검색 (스켈레톤 적용, 기존 executeSearch 교체)
    // --------------------------------------------------------
    async function executeSearch() {
        const query = $searchInput.value.trim();
        const ddc = $ddcSelect.value;

        currentQuery = query.replace(/\s+/g, '').toLowerCase();

        if (!query) {
            alert('검색어를 입력해주세요.');
            return;
        }

        document.getElementById('scanResultImage')?.remove();
        document.getElementById('scanSkeleton')?.remove();
        $imageSearchContainer.classList.remove('has-result');

        $searchResultMessage.textContent = '검색 중입니다...';
        showSkeleton();

        try {
            const params = new URLSearchParams({ q: query });
            if (ddc !== "") { params.append('ddc', ddc); }
            if (currentSchoolCode) { params.append('neis_code', currentSchoolCode); }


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
                $bookList.innerHTML = '';
                $searchResultMessage.textContent = '검색 결과가 없습니다.';
            }
        } catch (error) {
            console.error('검색 오류:', error);
            $bookList.innerHTML = '';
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
            const port = isPortrait();
            const stream = await navigator.mediaDevices.getUserMedia({
                video: {
                    facingMode: { ideal: 'environment' },
                    width: { ideal: port ? 6120 : 8260 },
                    height: { ideal: port ? 8260 : 6120 },
                    aspectRatio: { ideal: port ? 3 / 4 : 4 / 3 }
                },
                audio: false,
            });

            // 기기가 지원하는 최대 해상도로 재요청
            const track = stream.getVideoTracks()[0];
            imageCapture = CAN_TAKE_PHOTO ? new ImageCapture(track) : null;
            const caps = track.getCapabilities ? track.getCapabilities() : null;
            if (caps && caps.width && caps.height) {
                try {
                    await track.applyConstraints({
                        width: { ideal: caps.width.max },
                        height: { ideal: caps.height.max }
                    });
                } catch (e) {
                    console.warn('최대 해상도 적용 실패:', e);
                }
            }
            console.log('카메라 해상도:', track.getSettings().width, 'x', track.getSettings().height);

            $video.srcObject = stream;
            $video.style.display = 'block';
            $photo.style.display = 'none';
            $captureBtn.style.display = 'block';
            $captureBar.style.display = 'none';

        } catch (error) {
            console.error('카메라 연동 실패:', error);
            alert('카메라 접근 권한이 필요하거나 기기에서 카메라를 지원하지 않습니다.');
        }
    }

    function isPortrait() {
        return window.innerHeight > window.innerWidth;
    }

    function updateCameraOrientation() {
        const port = isPortrait();
        $cameraPage.classList.toggle('port', port);
        $cameraPage.classList.toggle('land', !port);
    }

    window.addEventListener('resize', updateCameraOrientation);



    function resetCameraUI() {
        pendingDataUrl = null;
        $photo.removeAttribute('src');
        $photo.style.display = 'none';
        $captureBar.style.display = 'none';
        $video.style.display = 'block';
        $captureBtn.style.display = 'block';
    }

    function openCameraFullscreen() {
        resetCameraUI();
        document.body.style.overflow = 'hidden';
        updateCameraOrientation();
        $cameraPage.style.display = 'flex';
        connectCamera();
    }

    function closeCameraFullscreen() {
        $cameraPage.style.display = 'none';
        document.body.style.overflow = '';
        stopCamera();
    }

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
        if (capturing) return;
        const context = $canvas.getContext('2d');
        if (!context) return;
        capturing = true;
        $captureBtn.disabled = true;

        try {
            let source = $video, vw = $video.videoWidth, vh = $video.videoHeight;
            let bitmap = null;

            // 지원되는 브라우저는 센서 최대 해상도의 정지 사진 사용
            if (imageCapture) {
                try {
                    const caps = await imageCapture.getPhotoCapabilities();
                    const blob = await imageCapture.takePhoto({
                        imageWidth: caps.imageWidth.max,
                        imageHeight: caps.imageHeight.max
                    });
                    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
                    source = bitmap; vw = bitmap.width; vh = bitmap.height;
                } catch (e) {
                    console.warn('정지 사진 촬영 실패, 영상 프레임 사용:', e);
                }
            }
            if (!vw || !vh) return;

            const target = vw >= vh ? 4 / 3 : 3 / 4;
            let sw = vw, sh = vh;
            if (vw / vh > target) sw = Math.round(vh * target);
            else sh = Math.round(vw / target);
            const sx = Math.floor((vw - sw) / 2), sy = Math.floor((vh - sh) / 2);

            $canvas.width = sw;
            $canvas.height = sh;
            context.drawImage($video, sx, sy, sw, sh, 0, 0, sw, sh);
            if (bitmap) bitmap.close();

            scanPortrait = $canvas.height > $canvas.width;
            pendingDataUrl = $canvas.toDataURL('image/jpeg', 0.95);
            $photo.src = pendingDataUrl;

            $video.style.display = 'none';
            $photo.style.display = 'block';
            $captureBtn.style.display = 'none';
            $captureBar.style.display = 'flex';

            stopCamera();
        } finally {
            capturing = false;
            $captureBtn.disabled = false;
        }
    }




    $confirmBtn.addEventListener('click', async () => {
        if (!pendingDataUrl) return;
        const dataUrl = pendingDataUrl;
        pendingDataUrl = null;
        closeCameraFullscreen();
        await uploadScannedImage(dataUrl);
    });


    $captureBtn.addEventListener('click', handleCapture);

    // 결과 이미지 확대 모달
    // 결과 이미지 확대 모달 (휠/핀치/드래그/더블클릭)
    const $zoomModal = document.createElement('div');
    $zoomModal.className = 'zoom-modal';
    $zoomModal.innerHTML = `
        <button type="button" class="zoom-modal-close" aria-label="닫기">✕</button>
        <div class="zoom-stage"><img alt="스캔 결과 확대" draggable="false" /></div>`;
    document.body.appendChild($zoomModal);

    const $zoomStage = $zoomModal.querySelector('.zoom-stage');
    const $zoomImg = $zoomStage.querySelector('img');
    const ZOOM_MIN = 1, ZOOM_MAX = 8;
    const zoom = { scale: 1, x: 0, y: 0 };
    const pointers = new Map();
    let lastDist = 0, lastCx = 0, lastCy = 0;

    function applyZoom() {
        $zoomImg.style.transform = `translate(${zoom.x}px, ${zoom.y}px) scale(${zoom.scale})`;
    }

    // 화면 좌표(cx, cy)를 기준으로 newScale까지 확대/축소
    function zoomAt(cx, cy, newScale) {
        newScale = Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, newScale));
        const r = $zoomStage.getBoundingClientRect();
        const px = cx - (r.left + r.width / 2);
        const py = cy - (r.top + r.height / 2);
        const qx = (px - zoom.x) / zoom.scale;
        const qy = (py - zoom.y) / zoom.scale;
        zoom.scale = newScale;
        zoom.x = px - newScale * qx;
        zoom.y = py - newScale * qy;
        if (newScale === 1) { zoom.x = 0; zoom.y = 0; }
        applyZoom();
    }

    function openZoomModal(src) {
        $zoomImg.src = src;
        zoom.scale = 1; zoom.x = 0; zoom.y = 0;
        applyZoom();
        $zoomModal.classList.add('open');
    }

    function closeZoomModal() {
        $zoomModal.classList.remove('open');
    }

    $zoomStage.addEventListener('wheel', (e) => {
        e.preventDefault();
        zoomAt(e.clientX, e.clientY, zoom.scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2));
    }, { passive: false });

    $zoomStage.addEventListener('dblclick', (e) => {
        zoomAt(e.clientX, e.clientY, zoom.scale > 1 ? 1 : 3);
    });

    $zoomStage.addEventListener('pointerdown', (e) => {
        $zoomStage.setPointerCapture(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            lastDist = Math.hypot(a.x - b.x, a.y - b.y);
            lastCx = (a.x + b.x) / 2;
            lastCy = (a.y + b.y) / 2;
        }
    });

    $zoomStage.addEventListener('pointermove', (e) => {
        if (!pointers.has(e.pointerId)) return;
        const prev = pointers.get(e.pointerId);
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });

        if (pointers.size === 1 && zoom.scale > 1) {
            zoom.x += e.clientX - prev.x;
            zoom.y += e.clientY - prev.y;
            applyZoom();
        } else if (pointers.size === 2) {
            const [a, b] = [...pointers.values()];
            const dist = Math.hypot(a.x - b.x, a.y - b.y);
            const cx = (a.x + b.x) / 2;
            const cy = (a.y + b.y) / 2;
            zoom.x += cx - lastCx;
            zoom.y += cy - lastCy;
            zoomAt(cx, cy, zoom.scale * (dist / lastDist));
            lastDist = dist; lastCx = cx; lastCy = cy;
        }
    });

    ['pointerup', 'pointercancel'].forEach(type => {
        $zoomStage.addEventListener(type, (e) => pointers.delete(e.pointerId));
    });

    $zoomModal.querySelector('.zoom-modal-close').addEventListener('click', closeZoomModal);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') closeZoomModal();
    });



    function showScanResult(message, imageUrl, loading = false) {
        $searchResultMessage.textContent = message;
        $imageSearchContainer.classList.add('has-result');

        document.getElementById('scanResultImage')?.remove();
        document.getElementById('scanSkeleton')?.remove();

        if (loading) {
            const sk = document.createElement('div');
            sk.id = 'scanSkeleton';
            sk.className = 'skeleton scan-skeleton';
            applyScanShape(sk);
            $searchResultMessage.before(sk);
        } else if (imageUrl) {
            const img = document.createElement('img');
            img.id = 'scanResultImage';
            img.className = 'scan-result-image';
            applyScanShape(img);
            img.src = `${API_BASE_URL}${imageUrl}`;
            img.alt = '스캔 결과';
            img.addEventListener('click', () => openZoomModal(img.src));
            $searchResultMessage.before(img);
        }
    }


    function getImageSize(src) {
        return new Promise((resolve) => {
            const im = new Image();
            im.onload = () => resolve({ w: im.naturalWidth, h: im.naturalHeight });
            im.onerror = () => resolve({ w: 4, h: 3 });
            im.src = src;
        });
    }

    function applyScanShape(el) {
        el.style.aspectRatio = scanPortrait ? '3 / 4' : '4 / 3';
        if (scanPortrait) el.style.maxWidth = '18rem';
    }


    async function uploadScannedImage(dataUrl) {
        const size = await getImageSize(dataUrl);
        scanPortrait = size.h > size.w;
        showScanResult('이미지를 분석하는 중입니다...', null, true);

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

    // ===== 색상 테마 =====
    const THEMES = [
        { id: 'wine', name: '와인', seed: '#793747', accent: '#8C584A', paper: '#F5F0E5' },
        { id: 'forest', name: '숲', seed: '#2F6B4F', accent: '#6B7F3A', paper: '#EEF1E6' },
        { id: 'ocean', name: '바다', seed: '#2F5F8F', accent: '#3A7F8C', paper: '#E9EFF4' },
    ];
    const $themeList = document.getElementById('themeList');
    const $customSeed = document.getElementById('customSeed');
    const rootStyle = document.documentElement.style;

    function applyTheme(t) {
        rootStyle.setProperty('--seed', t.seed);
        if (t.accent) rootStyle.setProperty('--accent-seed', t.accent);
        else rootStyle.removeProperty('--accent-seed');
        if (t.paper) rootStyle.setProperty('--paper-seed', t.paper);
        else rootStyle.removeProperty('--paper-seed');
        localStorage.setItem('theme', JSON.stringify(t));
        document.querySelectorAll('.theme-chip').forEach((b) =>
            b.classList.toggle('active', b.dataset.id === t.id));
    }

    THEMES.forEach((t) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'theme-chip';
        b.dataset.id = t.id;
        b.style.setProperty('--chip', t.seed);
        b.innerHTML = `<i></i>${t.name}`;
        b.addEventListener('click', () => applyTheme(t));
        $themeList.appendChild(b);
    });

    $customSeed.addEventListener('input', () => {
        // 직접 선택: 포인트색·종이색은 주색에서 OKLab으로 자동 파생
        const seed = $customSeed.value;
        rootStyle.setProperty('--accent-seed', `oklab(from ${seed} calc(l + 0.07) calc(a * 0.6) calc(b * 1.2))`);
        rootStyle.setProperty('--paper-seed', `oklab(from ${seed} 0.955 calc(a * 0.15) calc(b * 0.15))`);
        localStorage.setItem('theme', JSON.stringify({
            id: 'custom',
            seed,
            accent: `oklab(from ${seed} calc(l + 0.07) calc(a * 0.6) calc(b * 1.2))`,
            paper: `oklab(from ${seed} 0.955 calc(a * 0.15) calc(b * 0.15))`,
        }));
        rootStyle.setProperty('--seed', seed);
        document.querySelectorAll('.theme-chip').forEach((b) => b.classList.remove('active'));
    });

    (function initTheme() {
        let saved = null;
        try { saved = JSON.parse(localStorage.getItem('theme') || 'null'); } catch (e) { }
        const t = (saved && THEMES.find((x) => x.id === saved.id)) || null;
        if (t) applyTheme(t);
        else if (saved && saved.id === 'custom') $customSeed.value = saved.seed;
        else applyTheme(THEMES[0]);
    })();

    loadSchools();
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