# Postcrossing Dashboard

A personal project for exploring and visualizing postcard exchanges around the world.

## Features

- Interactive animated world map
- Sent and received postcard statistics
- Country-level statistics
- Travel distances in miles and kilometers
- Delivery time analysis
- Historical activity
- Links to original registered postcards

## Screenshots

### Main dashboard

![Postcard totals and a world map of sent and received postcards](screenshots/readme/01-main-dashboard.png)

### Interactive world map

![World map with filters for direction, year, country, and transit time](screenshots/readme/02-interactive-world-map.png)

### Country statistics

![Postcard totals, median transit time, and a map of towns in Germany](screenshots/readme/03-country-statistics.png)

### Historical activity

![Annual postcard activity and transit-time charts](screenshots/readme/04-historical-activity.png)

## Project Status

This project is under active development.

It started as a personal hobby project combining my interest in Postcrossing, data visualization, and software development.

## Run the demo locally

Install Node.js 24, then run:

```bash
npm install
npm run demo:setup
npm run dev
```

Open the local address printed by Astro. The demo uses fictional journeys and postcard IDs. The setup command stops if any destination file already exists. Use a fresh checkout for the demo if you already have personal data in this project.

The map's land and labels also need the local basemap and fonts. Install the [pmtiles CLI](https://github.com/protomaps/go-pmtiles) and run `bash scripts/fetch-basemap.sh`. The first download is approximately 43 MB. Without it the data and charts still load, but the basemap is missing.

Run `npm run build` for a production build.

## Privacy

The public repository does not include personal postcard archives, authentication credentials, or private user information.

## Disclaimer

This is an independent, non-commercial project and is not affiliated with or endorsed by Postcrossing.
