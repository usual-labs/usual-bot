/** Slows down an address that counts too often. An app needs it twice a day; the address isn't kept. */
export async function isTooMany(request, env) {
  const { success } = await env.COUNTS.limit({ key: request.headers.get('cf-connecting-ip') ?? '' })
  return !success
}
