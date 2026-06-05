const PREFIX = '[PP]';

export type LogContext = 'sidepanel' | 'background' | 'content' | 'storage' | 'messaging';

export function ppLog(ctx: LogContext, step: string, data?: unknown): void {
  const ts = new Date().toISOString().slice(11, 23);
  if (data !== undefined) {
    console.log(`${PREFIX}:${ctx} ${ts} | ${step}`, data);
  } else {
    console.log(`${PREFIX}:${ctx} ${ts} | ${step}`);
  }
}

export function ppWarn(ctx: LogContext, step: string, data?: unknown): void {
  const ts = new Date().toISOString().slice(11, 23);
  if (data !== undefined) {
    console.warn(`${PREFIX}:${ctx} ${ts} | ${step}`, data);
  } else {
    console.warn(`${PREFIX}:${ctx} ${ts} | ${step}`);
  }
}

export function ppError(ctx: LogContext, step: string, data?: unknown): void {
  const ts = new Date().toISOString().slice(11, 23);
  if (data !== undefined) {
    console.error(`${PREFIX}:${ctx} ${ts} | ${step}`, data);
  } else {
    console.error(`${PREFIX}:${ctx} ${ts} | ${step}`);
  }
}
