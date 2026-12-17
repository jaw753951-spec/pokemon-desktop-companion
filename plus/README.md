# 플러스 빌드 멀티플레이어 작업

외부에서 만든 1.0.5 플러스 빌드(친구 방 추가판)에 손댄 내용을 모아 둔 폴더입니다. 본 게임 빌드에는 쓰이지 않습니다.

- 이 폴더를 처음 넣은 커밋("Plus build 1.0.5 as received")이 받은 그대로의 원본입니다. 그다음 커밋과 비교하면 바뀐 부분만 볼 수 있습니다.
- `app/`, `package.json`: 플러스 빌드의 `resources/app.asar`를 푼 것과 같은 구성입니다.
- `game-data/`: 플러스 빌드 `resources/data`에서 바뀐 파일만 담았습니다(번역 추가 등). `generated/` 중 원본 백업이 없던 파일은 원본 커밋에 들어 있지 않습니다.
- 기술 애니메이션은 플러스 빌드 새 버전의 `data/generated/move-animations.json`과 `assets/move-animations/`를 그대로 씁니다. 손대지 않아서 여기에는 넣지 않았습니다.
- `relay/`: 온라인 중계 서버(Cloudflare Workers + Durable Objects)입니다. 배포 방법은 `relay/README.md`에 있습니다.
- `tools/`: 다시 패킹하는 스크립트, 숨긴 창으로 두 게임을 띄워 시험하는 도구, 번역 적용 스크립트(`tools/tr`)입니다. 경로가 작업하던 PC 기준으로 적혀 있으니 쓸 때 맞춰 바꿔야 합니다.

## 바꾼 것

- 친구 방을 "멀티플레이어 방" 화면으로 다시 만들었습니다. 무작위 초대 코드, 교환과 배틀, 채팅을 넣었고, 교환 칸은 10개입니다.
- 배틀 규칙은 방장만 정하고 친구가 동의합니다. 출전 수, 판돈, 준비·행동 시간, 기술 자동/직접 선택을 고를 수 있습니다.
- 배틀 화면: 기술 4개가 위에 있고, 아래에 교체 / 기술 확인 / 상태 확인 / 후퇴 메뉴가 2×2로 있습니다. 상태 확인에서는 날씨·필드와 나/상대 능력 변화를 볼 수 있습니다.
- 온라인: 같은 네트워크면 직접 연결하고, 아니면 중계 서버를 거칩니다. 연결이 잠깐 끊겨도 20초까지 기다립니다.
- 포획 공식을 원본 게임대로 되돌렸고, 일본어·스페인어 번역을 채웠습니다.

## 새 플러스 버전에서 가져온 것

새 버전 전체를 받지 않고 아래만 우리 코드에 옮겼습니다. HP 회복약 횟수 제한(리그전 표시 포함)과 친구 방 화면의 나머지 변경은 넣지 않았습니다.

- 기술 애니메이션과 효과음(`render/move-animation.mjs`, `core/audio.mjs`). 대전 장면에 붙이는 부분은 `tools/anim-port.mjs`로 적용했습니다. 친구 대전의 게스트 화면은 좌우가 바뀌어 보이므로, 애니메이션도 그 화면 기준으로 내 쪽/상대 쪽에 맞게 나옵니다.
- 교환 중 친구가 올린 칸을 누르면 뜨는 상세 팝업(`tools/detail-port.mjs`).
- 언어는 PokeAPI에 자료가 있는 프랑스어·독일어·이탈리아어만 넣었습니다. 포켓몬·기술·특성·도구·지역 이름과 설명은 PokeAPI 공식 문구(`tools/merge-lang2.mjs`, `tools/fill-text.mjs`, `tools/fill-live.mjs`, 언어는 `ADD=fr,de,it`)로 채웠습니다. 관장·사천왕·챔피언·트레이너 분류 이름은 PokeRogue 공개 번역 파일(github.com/pagefaultgames/pokerogue-locales 의 `trainer-names.json`, `trainer-classes.json`)의 공식 이름을 썼고, 화면 문구는 직접 번역했습니다(`tools/tr/fde*.mjs`, `tools/tr/apply-fde.mjs`).

## 다시 패킹

`tools/repack.mjs <작업 폴더> <플러스 게임 폴더> <임시 폴더>`를 실행하면 `app.asar`를 새로 만들고, exe 안의 asar 해시를 새 값으로 바꾼 `new.exe`를 만듭니다. 두 파일을 게임 폴더에 덮어쓰면 됩니다.
