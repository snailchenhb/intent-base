# Detection diff

- baseline: plain-playwright
- current: profile_sample_123
- changed: yes

| field | before | after |
| --- | --- | --- |
| summary.webdriver | true | false |
| summary.userAgent | ...HeadlessChrome/126... | ...Chrome/126... |
| summary.languages | `["en-US"]` | `["en-US","en"]` |
| summary.timezone | UTC | America/New_York |
| summary.screen | `{"width":800,"height":600,"dpr":1}` | `{"width":1920,"height":1080,"dpr":1}` |
| summary.hardwareConcurrency | 16 | 8 |
| summary.canvasHash | plain-canvas-7f3a9c | intent-canvas-a91e44 |
| summary.audioHash | plain-audio-1b2c3d | intent-audio-c84f10 |
| summary.webrtcLocalIpLeak | true | false |

Interpretation: the intent-base Profile removes the headless/automation tells
(`webdriver`, HeadlessChrome UA), aligns timezone/languages/screen to the
persona, and closes the WebRTC local-IP leak.
