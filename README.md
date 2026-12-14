# Repe

A sign-up site for get-togethers. Every guest picks at least 2 different things to bring, and items fill up so nobody brings the same thing.

## Put it online (about 10 minutes, one time only)
1. On github.com, create a new repository (it can be private) and upload everything in this folder.
2. On app.netlify.com: Add new site > Import an existing project > GitHub > pick the repo. Leave the settings as they are and click Deploy.
3. Site configuration > Environment variables: add `HOST_PIN` with a PIN only you know. Then Deploys > Trigger deploy.
4. Optional: rename the site to something like repe.netlify.app (Site configuration > Change site name).

## Every time you have people over
1. Open the site, tap "Host" at the bottom, and enter your PIN.
2. Fill in "Add a gathering" (name, date, time, place, note).
3. You land on that gathering's page. Copy its link and send it in your WhatsApp group.

As host you can also remove anyone's picks (the × next to their name) or remove a gathering.
Guests can change their own picks or cancel, from the same phone they signed up on.

## Editing (all on the site, signed in as Host)
- On a gathering's page, scroll to "Host tools": change the name, date, time, place and note, edit that gathering's items (add, remove, change amounts), or remove the gathering.
- On the home page, "Default list for new gatherings" sets the list every new gathering starts with, and how many items each guest must pick (2 to start).
- `public/repe.json` only holds the very first starting list. You never need to touch it.
