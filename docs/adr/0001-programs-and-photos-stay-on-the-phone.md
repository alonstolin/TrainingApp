# Programs and machine photos stay on the phone

The structured programs are bought material, and the machine photos are taken in gyms, but this repository and the site it deploys are public. So the repository holds only the engine. A program arrives as one JSON file the athlete imports, kept in IndexedDB (`packs`), and photos are stored there too (`machines`), as JPEG data URLs of about 100 KB. Both travel in the backup file, which makes it self-contained and private.

Rejected: committing the programs (publishes them), a private repository with private Pages (needs an organization on GitHub Enterprise Cloud), and a server (the app has none, and works offline because of it).

The cost is one manual step per phone, and a backup that grows with the number of photos.
