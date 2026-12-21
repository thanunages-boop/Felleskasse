# Felleskasse

En liten app for en felles kontantkasse på reise. Ingen innlogging; hver kasse ligger bak en hemmelig kassekode.

- Data: Firebase Firestore (anonym innlogging). Regler i `firestore.rules`.
- `firebase.js` er bygget fra `tools/fb.js` med `npx esbuild tools/fb.js --bundle --format=esm --minify --outfile=firebase.js` (firebase@13.4.0).
