export function codexDeliveryLabels(zh: boolean, busy: boolean, device: 'desktop' | 'mobile') {
  const desktop = {
    sending: zh ? '正在提交到 Codex…' : 'Sending to Codex…',
    started: zh ? '已提交新回合' : 'New turn submitted',
    steered: zh ? '已提交引导' : 'Steer submitted',
    stopping: busy ? (zh ? '已请求中断' : 'Interrupt requested') : '',
    queued: zh ? '已入队，等待原会话接收' : 'Queued. Waiting for the conversation to receive it.',
    received: zh ? '原会话已收到' : 'Received by the conversation',
    completed: zh ? '原会话已收到，本轮已完成' : 'Received and completed',
    interrupted: zh ? '原会话已收到，本轮已中断' : 'Received, then interrupted',
    failed: zh ? '原会话已收到，本轮执行失败' : 'Received, but the turn failed',
    offline: zh
      ? '请通过 Open-Codex.cmd 启动官方桌面端。草稿已保留。'
      : 'Open Desktop with Open-Codex.cmd. Draft retained.',
    unavailable: zh
      ? '当前账号或原会话不可用。未发送，请刷新后重试。'
      : 'Could not verify the account or conversation. Not sent. Refresh and retry.',
    invalid: zh ? '请输入非空文本，最长 128 KiB。' : 'Enter a text message up to 128 KiB.',
    unknown: zh
      ? '操作结果未知，请先核对桌面端，避免重复提交。'
      : 'Delivery uncertain. Check Desktop before sending again.'
  }
  if (device === 'desktop') {
    return desktop
  }
  return {
    ...desktop,
    sending: zh ? '正在发送…' : 'Sending…',
    queued: zh ? '已加入 Codex 队列' : 'Queued in Codex',
    received: zh ? 'Codex 已收到' : 'Received by Codex',
    completed: '',
    interrupted: zh ? '已中断' : 'Interrupted',
    failed: zh ? '回合失败' : 'Turn failed',
    unknown: zh
      ? '发送结果未知，核对后点此允许重试'
      : 'Delivery unknown. Check the chat, then tap to allow retry.',
    offline: zh
      ? '请在电脑上通过 Open-Codex.cmd 启动 Codex。草稿已保留。'
      : 'Open Desktop with Open-Codex.cmd. Draft retained.',
    unavailable: zh ? '当前会话无法发送，草稿已保留' : 'Chat unavailable. Draft retained.',
    invalid: zh
      ? '请检查内容和大小。图片上传过期时请移除后重新选择'
      : 'Check the message size. Remove and reselect expired images.'
  }
}
