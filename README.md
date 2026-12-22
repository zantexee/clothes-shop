# Clothes shop

A small shop two people can run from a phone. No payments: buyers order by WhatsApp, phone or a short form.

- `public/` is the website. `photo.js` cleans up photos on the phone itself, so there is no per-photo cost.
- `src/worker.js` is the server: products, stock and orders in Cloudflare D1, photos in Cloudflare KV.

## The trial on GitHub Pages

The `gh-pages` branch is a copy of `public/` that keeps everything on the visitor's own device: no password, nothing shared between phones, and a yellow bar that says so. After changing `public/`, run `sh publish-pages.sh`.

## Put it online for real (free Cloudflare plan)

1. Create a free account at cloudflare.com and install Node.js 22 or newer.
2. In this folder run `npm install`, then `npx wrangler login`.
3. `npm run deploy`. The first run creates the database and photo store and prints the shop's address.
4. `npm run password` and type the admin password you want. Use a long one: anyone who has it can edit the shop.
5. Open the address, tap "Administrare" at the bottom, sign in, and enter the phone number under "Magazin".

Links to share look like `https://<address>/p/<item>`; WhatsApp and Facebook show the photo, name and price.

## Try it on your computer

Put `ADMIN_PASSWORD=anything` in a file named `.dev.vars`, then `npm run dev`.

## Limits of the free plan

100,000 server requests and 1,000 photo-store writes a day, and 1 GB of photos. Each photo uses two writes, so about 500 new photos a day and a few thousand in total.

## Credits

Background model: U²-Netp (Apache 2.0), via rembg. Runtime: ONNX Runtime Web (MIT). Example photos: Clothing dataset by Alexey Grigorev and contributors (CC0); names, prices and stock on the examples are invented.
