// Only quota fields cross the verified Desktop bridge. Account identifiers and redemption IDs stay in Desktop.
export const desktopQuotaRead = `
  if(method==='desktopQuota'){
    const value=await client.sendRequest('account/rateLimits/read',{})
    const window=w=>w&&({usedPercent:w.usedPercent,windowDurationMins:w.windowDurationMins,resetsAt:w.resetsAt})
    const pool=p=>p&&({
      limitId:p.limitId,limitName:p.limitName,normalModelSlug:p.normalModelSlug,planType:p.planType,
      primary:window(p.primary),secondary:window(p.secondary),
      individualLimit:p.individualLimit&&{remainingPercent:p.individualLimit.remainingPercent,resetsAt:p.individualLimit.resetsAt},
      credits:p.credits&&{hasCredits:p.credits.hasCredits,unlimited:p.credits.unlimited,balance:p.credits.balance},
      spendControlReached:p.spendControlReached,rateLimitReachedType:p.rateLimitReachedType
    })
    const grants=value.rateLimitResetCredits
    return {ordinaryUsageAllowed:value.ordinaryUsageAllowed,rateLimits:pool(value.rateLimits),
      pools:Object.entries(value.rateLimitsByLimitId??{}).map(([key,p])=>({...pool(p),limitId:p?.limitId??key})),
      rateLimitResetCredits:grants&&{availableCount:grants.availableCount,totalEarnedCount:grants.totalEarnedCount,nextExpiresAt:grants.nextExpiresAt,
        credits:grants.credits?.map(({status,resetType,grantedAt,expiresAt,title,description})=>({status,resetType,grantedAt,expiresAt,title,description}))}}
  }
`
