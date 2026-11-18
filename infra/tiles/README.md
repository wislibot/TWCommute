# Map tiles: Taiwan's buildings

The app's maps draw buildings from `https://tiles.twcommute.com/buildings-tw.json`
(apps/mobile/src/lib/map-style.ts). They are Overture Maps' buildings, cut to Taiwan, Penghu,
Kinmen and Matsu (`taiwan-region.geojson`): in Hsinchu city 26,461 outlines against
OpenStreetMap's 7,536, the rest from the East Asian buildings dataset (Qian Shi et al., CC BY 4.0).
Credit: © OpenStreetMap contributors, © Overture Maps Foundation, Qian Shi et al.

## On the server

- `~/TWCommute/data/tiles/buildings-tw.pmtiles` (about 145 MB, z0–14)
- served by `pmtiles serve` on 127.0.0.1:8091 as the user service `twcommute-tiles.service`
  (this folder's copy goes in `~/.config/systemd/user/`)
- reached through the Cloudflare tunnel `twcommute` as `tiles.twcommute.com`
  (`~/.cloudflared/config.yml`)
- cached by Cloudflare for a day (Cache Rule "Map tiles" on twcommute.com: hostname
  tiles.twcommute.com, edge and browser TTL 86400 s), so a refresh shows within a day

## Refresh (Overture releases monthly)

```bash
cd ~/TWCommute/data/tiles
R=2026-10-21.0   # newest folder at https://overturemaps-us-west-2.s3.amazonaws.com/?list-type=2&prefix=release/&delimiter=/
~/.local/bin/pmtiles extract https://tiles.overturemaps.org/$R/buildings.pmtiles buildings-tw.new.pmtiles --region=taiwan-region.geojson
mv buildings-tw.new.pmtiles buildings-tw.pmtiles && systemctl --user restart twcommute-tiles.service
```
