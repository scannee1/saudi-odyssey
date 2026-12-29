# Saudi Odyssey

A web app that draws GPX drives on satellite images, plays them back and makes videos.

- `index.html` holds the page and styles.
- `sidebar.html` is a copy of `index.html` that makes a map strip for the right 20% of a 16:9 video. Make page changes in both files.
- `countries.js` holds simplified country borders from Natural Earth.
- `track.js` reads GPX files and works out the figures.
- `app.js` holds the map, camera, playback and video export.
- The Aa button opens the Style panel. Its settings stay on the phone.
- `vendor/` holds MapLibre GL 4.7.1 and mp4-muxer 5.

Put the folder on any static web host with HTTPS. There is no build step.
Drives stay in the browser of the phone. The app does not upload them.
Satellite images: Esri World Imagery. Keep the credit line. Ground height: AWS Terrain Tiles.
