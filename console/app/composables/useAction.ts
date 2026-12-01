/** Runs a write request and always tells the person when it failed. */
export function useAction() {
  const toast = useToast()
  const busy = ref(false)

  async function run(request: () => Promise<unknown>, failure: string, success?: string): Promise<boolean> {
    busy.value = true
    try {
      const result = await request()
      if (isDegraded(result)) throw new Error('degraded')
      if (success) toast.add({ title: success, color: 'success' })
      return true
    } catch (error) {
      toast.add({ title: failure, description: errorMessage(error), color: 'error' })
      return false
    } finally {
      busy.value = false
    }
  }

  return { busy, run }
}
