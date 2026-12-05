// Tell Bing/Yandex/etc. (IndexNow) which public URLs changed.
// Usage: node scripts/indexnow.mjs            -> submits every URL in /sitemap.xml
//        node scripts/indexnow.mjs URL [URL…] -> submits just those URLs
// The key file lives at public/<KEY>.txt and must stay deployed.
const HOST = 'darolfath.com'
const KEY = 'f89fb68054f0888545203d4e61e413f2'

let urls = process.argv.slice(2)
if (!urls.length) {
  const xml = await (await fetch(`https://${HOST}/sitemap.xml`)).text()
  urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'))
}
urls = urls.filter((u) => new URL(u).host === HOST).slice(0, 10000)
if (!urls.length) throw new Error('no URLs to submit')

const res = await fetch('https://api.indexnow.org/indexnow', {
  method: 'POST',
  headers: { 'Content-Type': 'application/json; charset=utf-8' },
  body: JSON.stringify({ host: HOST, key: KEY, keyLocation: `https://${HOST}/${KEY}.txt`, urlList: urls }),
})
console.log(`submitted ${urls.length} URLs -> HTTP ${res.status}`)
if (res.status !== 200 && res.status !== 202) console.log(await res.text())
