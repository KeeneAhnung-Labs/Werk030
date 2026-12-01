/** useFetch that reports a failed or degraded response as `failed`, so pages never show it as empty. */
export async function useApi<T>(url: string) {
  const res = await useFetch(url)
  const failed = computed(() => !!res.error.value || isDegraded(res.data.value))
  const data = computed(() => (failed.value ? null : (res.data.value as T | null | undefined) ?? null))
  return { data, failed, pending: res.pending, refresh: () => res.refresh() }
}
