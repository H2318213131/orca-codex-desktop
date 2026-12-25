import * as z from "zod";
const lazyZodSchema = z.lazy;

export const desktopCodexQuota = lazyZodSchema(() => {
  const text = z.string().max(256).nullish();
  const timestamp = z.union([z.number(), z.string().max(64)]).nullish();
  const window = z
    .object({
      usedPercent: z.number().nullish(),
      windowDurationMins: z.number().nullish(),
      resetsAt: z.number().nullish(),
    })
    .nullish();
  const pool = z.object({
    limitId: text,
    limitName: text,
    normalModelSlug: text,
    planType: text,
    primary: window,
    secondary: window,
    individualLimit: z
      .object({ remainingPercent: z.number().nullish(), resetsAt: z.number().nullish() })
      .nullish(),
    credits: z
      .object({
        hasCredits: z.boolean().nullish(),
        unlimited: z.boolean().nullish(),
        balance: z.union([z.string().max(64), z.number()]).nullish(),
      })
      .nullish(),
    spendControlReached: z.boolean().nullish(),
    rateLimitReachedType: text,
  });
  return z.object({
    ordinaryUsageAllowed: z.boolean().nullish(),
    rateLimits: pool.nullish(),
    pools: z.array(pool).max(128),
    rateLimitResetCredits: z
      .object({
        availableCount: z.number().nullish(),
        totalEarnedCount: z.number().nullish(),
        nextExpiresAt: timestamp,
        credits: z
          .array(
            z.object({
              status: text,
              resetType: text,
              grantedAt: timestamp,
              expiresAt: timestamp,
              title: text,
              description: z.string().max(2048).nullish(),
            }),
          )
          .max(256)
          .nullish(),
      })
      .nullish(),
  });
});
export type DesktopCodexQuota = z.infer<typeof desktopCodexQuota>;

function date(value: number | string | null | undefined, locale: string) {
  if (value == null || value === "") {
    return "";
  }
  const n = Number(value);
  const time = Number.isFinite(n) ? n * (n < 10000000000 ? 1000 : 1) : Date.parse(String(value));
  return Number.isFinite(time) && time > 0 ? new Date(time).toLocaleString(locale) : "";
}
export function codexQuotaLines(data: DesktopCodexQuota, locale: string) {
  const zh = locale.startsWith("zh");
  const lines: string[] = [];
  const yes = (v: boolean) => (v ? (zh ? "是" : "Yes") : zh ? "否" : "No");
  const add = (name: string, value: string | number | null | undefined) => {
    if (value != null && value !== "") {
      lines.push(`${name} · ${value}`);
    }
  };
  const reset = (time: number | string | null | undefined) => date(time, locale);
  const percent = (n: number) => `${Number(Math.max(0, Math.min(100, n)).toFixed(2))}%`;
  const base = data.rateLimits ?? data.pools.find((p) => p.limitId === "codex") ?? data.pools[0];
  add(zh ? "套餐" : "Plan", base?.planType);
  if (data.ordinaryUsageAllowed != null) {
    add(zh ? "常规用量可用" : "Standard usage available", yes(data.ordinaryUsageAllowed));
  }
  const pools = [
    ...(base ? [base] : []),
    ...data.pools.filter(
      (p) =>
        p !== base &&
        (!base || p.limitId !== base.limitId || p.normalModelSlug !== base.normalModelSlug),
    ),
  ];
  for (const p of pools) {
    const label = p.limitName || p.limitId || "Codex";
    if (pools.length > 1) {
      lines.push(label);
    }
    add(zh ? "模型" : "Model", p.normalModelSlug);
    for (const w of [p.primary, p.secondary]) {
      if (w?.usedPercent == null) {
        continue;
      }
      const n = w.windowDurationMins;
      const duration = !n
        ? zh
          ? "额度"
          : "Limit"
        : n % 1440 === 0
          ? n / 1440 + (zh ? " 天" : "d")
          : n % 60 === 0
            ? n / 60 + (zh ? " 小时" : "h")
            : n + (zh ? " 分钟" : "min");
      add(
        duration,
        zh
          ? `剩余 ${percent(100 - w.usedPercent)}，已用 ${percent(w.usedPercent)}`
          : `${percent(100 - w.usedPercent)} left, ${percent(w.usedPercent)} used`,
      );
      add(zh ? "重置时间" : "Resets", reset(w.resetsAt));
    }
    if (p.individualLimit?.remainingPercent != null) {
      add(
        zh ? "个人额度剩余" : "Individual limit remaining",
        percent(p.individualLimit.remainingPercent),
      );
      add(zh ? "重置时间" : "Resets", reset(p.individualLimit.resetsAt));
    }
    if (p.credits) {
      add(
        zh ? "积分余额" : "Credits",
        p.credits.unlimited
          ? zh
            ? "不限"
            : "Unlimited"
          : (p.credits.balance ??
              (p.credits.hasCredits === false ? (zh ? "无可用积分" : "None available") : null)),
      );
    }
    if (p.spendControlReached != null) {
      add(zh ? "已达消费上限" : "Spend cap reached", yes(p.spendControlReached));
    }
    add(zh ? "限制原因" : "Limit reason", p.rateLimitReachedType);
  }
  const grants = data.rateLimitResetCredits;
  add(zh ? "可用重置券" : "Available resets", grants?.availableCount);
  add(zh ? "累计获得" : "Total earned", grants?.totalEarnedCount);
  add(zh ? "下次到期" : "Next expiry", reset(grants?.nextExpiresAt));
  for (const credit of grants?.credits ?? []) {
    const status = credit.status?.toLowerCase();
    const translated: Record<string, string> = {
      available: "可用",
      used: "已使用",
      redeemed: "已兑换",
      expired: "已过期",
      consumed: "已使用",
      active: "有效",
    };
    add(
      credit.title || (zh ? "重置券" : "Reset credit"),
      [credit.resetType, zh && status ? (translated[status] ?? status) : status]
        .filter(Boolean)
        .join(" · "),
    );
    if (credit.description) {
      lines.push(credit.description);
    }
    add(zh ? "发放" : "Granted", reset(credit.grantedAt));
    add(zh ? "到期" : "Expires", reset(credit.expiresAt));
  }
  return lines;
}
