# Product Hunt

Login and API work is **deferred**. Connector exists; do not ask for the token in chat.

## Listing

- Product: https://www.producthunt.com/products/zothos?launch=zothos
- Featured badge `post_id=1276873` campaign `badge-zothos-2`
- Review badge `product_id=1333989`
- Oct 13 daily board closed. ZOTHOS finished 16 points / #66.

## Connector

- Repo: `/opt/producthunt-connector`
- CLI: `zoth-ph` (host `~/.local/bin` and chroot `/usr/local/bin`)
- Cockpit: `http://127.0.0.1:8121`
- Secret file (not created yet): `~/.config/zothos/producthunt.secret.json` mode 0600
- Desired URLs: `~/.config/zothos/producthunt.json`
- Never auto-post. GraphQL cannot PATCH website or GitHub.

## Operator leftovers

Visit website still GitHub. GitHub button still v3.1.0. GitHub homepage still `https://nullai.tech`.

## Related

- [[Public Surfaces]]
- [[Zoth OS]]
