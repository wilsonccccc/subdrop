# 보안 정책

[English](SECURITY.md) | [한국어](SECURITY.ko.md)

## 취약점 제보

보안 문제는 공개 이슈가 아니라 GitHub 비공개 보안 권고(`https://github.com/woocheol33/subdrop/security/advisories/new`)로 제보해 주세요.

## 기본 보안 설계

- 서버는 기본적으로 `127.0.0.1` 루프백 주소에만 바인딩돼요.
- `Host` 허용 목록으로 DNS 리바인딩 요청을 `421`로 차단해요.
- 설치별 랜덤 토큰(`~/.subdrop/token`, 권한 `0600`)이 모든 `/api/*` 요청에 필요해요.
- GET 이외 요청은 `application/json` 또는 `multipart/form-data`와 동일 출처(`Origin`)만 허용해요.
- 실행 파일·로컬 모델 경로는 HTTP로 받지 않고 환경변수로만 지정해요.
- API 키는 내 컴퓨터(`~/.subdrop/ai-config.json`, 권한 `0600`)에만 저장되며 기본 주소(`baseUrl`) 변경 시 자동 삭제되고, 호출자가 지정한 다른 주소로는 전송하지 않아요.
