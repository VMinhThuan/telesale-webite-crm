/** Giới hạn số việc bất đồng bộ chạy cùng lúc (tránh dồn hàng trăm request lên ERP một lượt) */
export function createLimiter(max: number) {
  let active = 0
  const queue: Array<() => void> = []
  const release = () => {
    active--
    queue.shift()?.()
  }
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= max) await new Promise<void>((resolve) => queue.push(resolve))
    active++
    try {
      return await task()
    } finally {
      release()
    }
  }
}
