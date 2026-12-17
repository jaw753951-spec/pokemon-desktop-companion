# 멀티플레이어 중계 서버

다른 집에 있는 친구도 초대 코드만으로 멀티플레이어 방에 들어올 수 있게 해 주는 작은 서버입니다.
Cloudflare Workers와 Durable Objects 위에서 돌아가고, 무료 플랜 안에서 쓸 수 있습니다.

- 방장의 게임이 이 서버에 접속해 두고, 친구의 게임도 같은 방 번호로 접속합니다. 서버는 두 게임 사이에서 메시지를 전달만 합니다.
- 방 번호는 초대 코드의 비밀값에서 만들어지며, 서버는 이 번호로 비밀값을 알아낼 수 없습니다. 게임 내용(교환, 대전 판정)은 여전히 방장의 게임이 처리합니다.
- 같은 네트워크에 있으면 예전처럼 직접 연결되고, 중계 서버는 다른 곳에 있는 친구가 들어올 때 쓰입니다.

## 배포 (처음 한 번)

1. https://dash.cloudflare.com/sign-up 에서 무료 계정을 만듭니다.
2. 이 폴더(`relay`)에서 PowerShell을 열고 Cloudflare에 로그인합니다. 브라우저가 열리면 허용을 누릅니다.

   ```powershell
   npx.cmd wrangler login
   ```

3. 배포합니다. 처음이라면 workers.dev 하위 도메인 이름을 정하라는 안내가 나올 수 있습니다.

   ```powershell
   npx.cmd wrangler deploy
   ```

4. 끝에 나오는 주소(`https://pdc-friend-relay.<이름>.workers.dev`)를 게임 쪽에 알려 주면 됩니다.
   게임은 이 주소를 `wss://`로 바꿔 `app/main/friends.mjs`의 `RELAY_URL`에 넣고 다시 패킹합니다.

배포가 잘 됐는지는 브라우저에서 `https://pdc-friend-relay.<이름>.workers.dev/health` 를 열어 `ok`가 나오는지 보면 됩니다.

## 내 PC에서 시험

```powershell
npm run dev
```

`ws://127.0.0.1:8787` 에 같은 서버가 뜹니다. 게임을 `PDC_RELAY_URL=ws://127.0.0.1:8787` 환경 변수로 실행하면 이 서버를 씁니다.
`PDC_RELAY_ONLY=1`을 함께 주면 친구 쪽 게임이 같은 네트워크 연결을 건너뛰고 중계 서버로만 들어갑니다.

## 사용량

무료 플랜의 Durable Objects는 하루 10만 요청까지이며, WebSocket으로 받은 메시지는 20개를 1요청으로 셉니다.
대전 중에는 친구 게임이 0.2초마다 상태를 묻고 방장이 답하므로, 5분짜리 한 판에 메시지 약 3,000개, 요청으로는 약 150개가 쓰입니다.
하루에 수백 판을 해도 무료 한도 안에 들어갑니다.
