import type { PersonaV1 } from "../api/types";

interface Props {
  persona: PersonaV1;
}

const WEBRTC_LABEL: Record<PersonaV1["webrtcPolicy"], string> = {
  disable_non_proxied_udp: "禁用非代理 UDP",
  default_public_interface_only: "仅默认公共接口",
};

/**
 * Read-only presentation of the locale / timezone / screen / CPU / memory /
 * WebRTC persona hints. Personas are derived from the seed and never edited
 * by hand, so this section is display-only.
 */
export function PersonaFormSection({ persona }: Props) {
  return (
    <dl className="kv">
      <dt>语言</dt>
      <dd>{persona.languages.join(", ")}</dd>
      <dt>Accept-Language</dt>
      <dd className="kv__mono">{persona.acceptLanguage}</dd>
      <dt>时区</dt>
      <dd>{persona.timezoneId}</dd>
      <dt>屏幕</dt>
      <dd>
        {persona.screen.width}×{persona.screen.height} @{" "}
        {persona.screen.deviceScaleFactor}x
      </dd>
      <dt>CPU 核心</dt>
      <dd>{persona.hardwareConcurrency}</dd>
      <dt>内存 (GB)</dt>
      <dd>{persona.deviceMemory}</dd>
      <dt>WebRTC</dt>
      <dd>{WEBRTC_LABEL[persona.webrtcPolicy]}</dd>
    </dl>
  );
}
