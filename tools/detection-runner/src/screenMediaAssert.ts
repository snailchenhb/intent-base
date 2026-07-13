/**
 * Screen / cssMedia probe assertions for detection-runner reports.
 */

export interface PersonaScreen {
  width: number;
  height: number;
  deviceScaleFactor: number;
  taskbarReservedHeight?: number;
}

export interface ScreenGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

function effectiveTaskbarHeight(screen: PersonaScreen): number {
  return screen.taskbarReservedHeight && screen.taskbarReservedHeight > 0
    ? screen.taskbarReservedHeight
    : 40;
}

/** Assert screen-media-probe __intentBaseCollect payload against persona screen. */
export function assertScreenMedia(
  data: unknown,
  persona: { screen: PersonaScreen },
): { pass: boolean; gates: ScreenGateResult[] } {
  const probe = data as {
    screen?: Record<string, unknown>;
    window?: { devicePixelRatio?: number; innerWidth?: number };
    cssMedia?: { deviceWidthQuery?: number; deviceHeightQuery?: number };
    derived?: Record<string, unknown>;
  };
  const screen = persona.screen;
  const taskbar = effectiveTaskbarHeight(screen);
  const d = probe.derived ?? {};

  const gates: ScreenGateResult[] = [
    {
      name: "screenMatchesPersona",
      ok:
        probe.screen?.width === screen.width &&
        probe.screen?.height === screen.height &&
        Math.abs((probe.window?.devicePixelRatio ?? 0) - screen.deviceScaleFactor) < 0.01,
      actual: {
        width: probe.screen?.width,
        height: probe.screen?.height,
        dpr: probe.window?.devicePixelRatio,
      },
      expected: screen,
    },
    {
      name: "availHasTaskbarInset",
      ok: d.availHasTaskbarInset === true,
      actual: probe.screen?.availHeight,
      expected: screen.height - taskbar,
    },
    {
      name: "deviceWidthQueryMatchScreen",
      ok: d.deviceWidthQueryMatchScreen === true,
      actual: probe.cssMedia?.deviceWidthQuery,
      expected: screen.width,
    },
    {
      name: "deviceHeightQueryMatchScreen",
      ok: d.deviceHeightQueryMatchScreen === true,
      actual: probe.cssMedia?.deviceHeightQuery,
      expected: screen.height,
    },
    {
      name: "innerWidthLessThanScreen",
      ok: d.innerWidthLessThanScreen === true,
      actual: probe.window?.innerWidth,
      expected: `< ${screen.width}`,
    },
  ];

  const pass = gates.every((g) => g.ok);
  return { pass, gates };
}
