/**
 * F-010 audio probe gates (render-time commit + copyToChannel trap).
 */

export function buildAudioF010Gates(probeA, probeB) {
  const audioA = probeA?.audio ?? {};
  const audioB = probeB?.audio ?? {};

  return [
    {
      name: "audioHashPresent",
      ok: typeof audioA.channelHash === "string" && audioA.channelHash.length > 0,
      actual: audioA.channelHash ?? null,
      expected: "non-empty sha-256 hex",
    },
    {
      name: "copyToChannelTrapOk",
      ok: audioA.copyToChannelTrapOk === true,
      actual: audioA.copyToChannelTrapOk ?? null,
      expected: true,
      backlog: "F-010",
    },
    {
      name: "copyFromChannelHashPresent",
      ok: typeof audioA.copyHash === "string" && audioA.copyHash.length > 0,
      actual: audioA.copyHash ?? null,
      expected: "non-empty sha-256 hex",
    },
    {
      name: "analyserFloatFreqHashPresent",
      ok:
        typeof audioA.analyserFloatFrequencyHash === "string" &&
        audioA.analyserFloatFrequencyHash.length > 0,
      actual: audioA.analyserFloatFrequencyHash ?? null,
      expected: "non-empty sha-256 hex",
    },
    {
      name: "audioHashStableAcrossRuns",
      ok: probeB ? audioA.channelHash === audioB.channelHash : true,
      actual: probeB
        ? { first: audioA.channelHash, second: audioB.channelHash }
        : { singleRun: audioA.channelHash },
      expected: "equal",
    },
    {
      name: "copyToChannelTrapStableAcrossRuns",
      ok: probeB
        ? audioA.copyToChannelTrapOk === true && audioB.copyToChannelTrapOk === true
        : audioA.copyToChannelTrapOk === true,
      actual: probeB
        ? {
            first: audioA.copyToChannelTrapOk,
            second: audioB.copyToChannelTrapOk,
          }
        : audioA.copyToChannelTrapOk,
      expected: true,
    },
    {
      name: "webrtcNoLocalIpLeak",
      ok: probeA?.webrtc?.localIpLeak !== true,
      actual: probeA?.webrtc?.localIpLeak ?? null,
      expected: false,
    },
  ];
}

export function buildF010Checklist(report) {
  const lines = [
    "# F-010 Audio verification checklist",
    "",
    `Profile: ${report.profileId}`,
    `Checked: ${report.checkedAt}`,
    `Chrome: ${report.chromePath ?? "(default intentbase out)"}`,
    "",
    "## Local gates (canvas-audio-webrtc)",
    "",
  ];
  for (const gate of report.gates ?? []) {
    lines.push(`- [${gate.ok ? "x" : " "}] **${gate.name}**${gate.backlog ? ` (${gate.backlog})` : ""}`);
    if (!gate.ok) {
      lines.push(`  - actual: \`${JSON.stringify(gate.actual)}\``);
    }
  }
  if (report.regression) {
    lines.push("", "## Regression (F-002 + F-010)", "");
    for (const [k, v] of Object.entries(report.regression.gates ?? {})) {
      lines.push(`- [${v ? "x" : " "}] ${k}`);
    }
  }
  if (report.creepjs) {
    lines.push("", "## CreepJS HTML (informational)", "");
    lines.push(`- Audio section flagged: ${report.creepjs.audioFlagged ? "yes" : "no"}`);
    lines.push(`- trap lie: ${report.creepjs.audioTrapLie ? "yes" : "no"}`);
    lines.push(`- sum lie: ${report.creepjs.audioSumLie ? "yes" : "no"}`);
    if (report.creepjs.htmlPath) {
      lines.push(`- artifact: \`${report.creepjs.htmlPath}\``);
    }
  }
  lines.push(
    "",
    `**Overall: ${report.pass ? "PASS" : "FAIL"}**`,
    "",
    "## Reproduce",
    "",
    "```powershell",
    `validation/scripts/run_f010_audio_verify.ps1 -ProfileId ${report.profileId}`,
    "```",
  );
  return lines.join("\n");
}
