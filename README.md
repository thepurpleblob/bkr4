# bkr4

## Routine production deployment: start here

For application code changes, commit and push locally. Then SSH into production,
change into the existing repository directory, and run:

```sh
git pull --ff-only
./compose.sh
```

That is the normal deployment procedure. Stop if either command fails; do not
discard production's local configuration to make a pull succeed.

`compose.sh` is a small wrapper around Docker Compose. With no arguments it
rebuilds and starts the website (`bkrailway`) and the metadata service
(`social-previews`). It automatically reads the normal configuration from
`.env` and the signing secret from `.env.directus`. No `set -a`, sourcing or
manual exports are needed.

### What does not need redeploying?

- CMS text, images and Open Graph fields: save them in Directus; no commands
  are needed. Page metadata is read from the CMS on the next HTTP request.
- Facebook/iMessage previews can still be cached by those platforms.
- Ordinary website deployments do not require signing-secret rotation or a
  separate Directus restart.

### Keep the existing secret

`.env.directus` is a private file on the production server. Keep it unchanged
across deployments and back it up securely. It is intentionally absent from Git.
**Do not repeat the secret-generation steps below during routine deployments.**
If it is missing, restore it from a secure backup rather than generating a new
secret as a troubleshooting step.

### Useful checks

```sh
./compose.sh ps
./compose.sh logs --tail=50 social-previews
./compose.sh logs --tail=50 directus
```

If the CMS returns 502 immediately after an intentional Directus restart,
allow it time to start, then check its status and logs if the error persists.
Do not change the secret or remove volumes to resolve a startup error. Do not
share secrets, credentials or unredacted sensitive logs.

## Directus signing secret: initial setup or deliberate rotation only

Docker Compose requires `DIRECTUS_SECRET`. Do not put
it in the tracked `.env` or Compose file. Generate a unique secret once on each
deployment host and keep it in the ignored `.env.directus` file:

```sh
(umask 077; set -C; printf 'DIRECTUS_SECRET=%s\n' "$(openssl rand -hex 32)" > .env.directus)
```

The command refuses to overwrite an existing file. Use `./compose.sh` instead
of `docker compose`: it automatically loads both `.env` and `.env.directus`.
There is no need to source the secret file or export variables in each shell.
If the file is missing or the secret is empty, the command fails explicitly.

Keep the file restricted to its owner and retain it across deployments. It is
excluded from Git and Docker build contexts. Docker administrators can still
access container environment variables.

To rotate the previously fixed signing secret, create the new secret file on
the deployment host, then recreate Directus without changing its data volumes:

```sh
./compose.sh up -d --no-deps --force-recreate directus
```

Rotation invalidates existing signed sessions/tokens, requiring users to log
in again. Removing bootstrap administrator settings does not remove or modify
accounts in an existing database. For a fresh database, follow Directus's
initial-administrator setup rather than reusing shared credentials. No shared
bootstrap credentials are supplied by this repository. The Directus port
binding is unchanged.

## Social sharing previews

Social sharing previews for `/page/:slug` are generated on request by the
`social-previews` Node service. Nginx proxies these URLs (including trailing
slashes and `.html` URLs) and `/birkhill` to the service, which inserts current
published CMS metadata into the built Vue HTML. The app and its assets continue
to work normally. Each request reads Directus without a service-side cache,
and responses use `Cache-Control: no-store`, so CMS changes need no rebuild.
Directus must allow public reads of published pages, carousel images, events
and specials. Missing/unpublished pages return 404; CMS failures are logged and
return 502 rather than an incorrect default preview.

`npm run build` generates the homepage/static-route previews, default image and
runtime HTML template without contacting the CMS. `VITE_CMS_ENDPOINT` still
configures the Vue app; Docker Compose also passes it as `CMS_ENDPOINT` to the
preview service. Set it in the project's `.env` before deploying.

Deploy this change and subsequent application changes with:

```sh
git pull --ff-only
./compose.sh
```

With no arguments, `./compose.sh` rebuilds and starts the website and preview
service. Explicit arguments are passed through to Docker Compose, for example
`./compose.sh ps` or `./compose.sh logs --tail=50 social-previews`.

No deployment is needed for later CMS-only changes. Social platforms can still
cache older previews: check the deployed page's HTML source for its `og:image`
and `og:url` before refreshing cached previews using Facebook's Sharing Debugger.
Pages without an Open Graph, carousel or matching event/special image use the
default railway image.

Run `node --test scripts/generate-social-previews.test.js` to test generation
and HTTP behavior, including immediate CMS updates and failure responses.
The runtime service is part of the Docker deployment, not Vite's dev server.

For optional page-specific previews, add these nullable fields to the Directus
`Page` collection and allow the public role to read them:

- `og_title`: text; the complete social preview title.
- `og_description`: plain text; the social preview description.
- `og_image`: a single Directus file/image field; the selected image must be
  publicly accessible.

These fields also control the Twitter card. Blank or missing fields fall back
independently to the existing title, description and carousel/event/default
image choices. The fields are optional and need not exist in Directus. Changes
to their values are reflected on the next page request.

## Page videos

The optional `Page.videofile` field accepts an uploaded MP4. Its Directus file
and field must be publicly readable. Pages play it with Video.js; if both
`videofile` and the existing YouTube `video` embed are set, the uploaded video
takes precedence. Pages without an uploaded video continue to show the embed.
Uploaded videos autoplay muted and loop continuously; viewers can unmute them
using the controls. The reusable `VideoPlayer` component accepts
an MP4 URL as its `src` prop.

On the homepage, an uploaded MP4 in `homepage.videofile` replaces the hero
image. Optional HTML in `homepage.videofile_html` appears below the video.
When no video is set, the existing hero image and text remain in place. The
homepage fields and video file must also be publicly readable in Directus.

Page carousel images are ordered by ascending `sort`, then by ascending ID.
Social previews use the first image in that order unless an Open Graph image
is specified.

## DigiTickets: initial authentication

Documentation link: https://api-doc.digitickets.co.uk/v2

The PHP container provides a read-only Santa availability demo. Docker Compose
starts it with the web service and restarts it automatically; authentication
still requires the one-time command below.

### Configure credentials

Create `.env.digitickets` in the project root, and restrict its permissions:

```sh
touch .env.digitickets
chmod 600 .env.digitickets
```

Edit it locally, replacing the placeholders with your credentials:

```dotenv
DIGITICKETS_USERNAME='your username'
DIGITICKETS_PASSWORD='your password'
```

Compose supports single-quoted literal values; escape a single quote inside a
value as `\'`. Do not put credentials in the tracked `.env`, commit them, or
share the file. `.env.digitickets` is excluded from Git and Docker build
contexts. Container environment variables remain accessible to Docker
administrators on the host.

### Start and authenticate

```sh
./compose.sh up -d digitickets
./compose.sh exec digitickets php -r "echo file_get_contents('http://127.0.0.1:8080/health'), PHP_EOL;"
./compose.sh exec digitickets php authenticate.php
```

The health check should return `{"status":"ok"}`. It checks only the PHP
service, not the credentials or DigiTickets. Port 8080 in the container is
bound to `127.0.0.1:18080` on the host for the Vite development proxy. Nginx
routes the public availability endpoint to the container over the Docker network.

The authentication command sends the username and password to DigiTickets over
HTTPS. On success it stores the returned key in the `digitickets_key` Docker
volume, readable only by the file owner. It does not print the key. The command
will not make another authentication request while that file exists, because
DigiTickets documents authentication as a one-time request. If you have already
generated a key elsewhere, check with DigiTickets whether generating another
key affects it before running the command.

If credentials change, recreate the container to load them:

```sh
./compose.sh up -d --force-recreate digitickets
```

Recreating or stopping the container preserves the key volume. Do not remove
that volume or run `./compose.sh down -v` unless you intend to discard its
contents. Key expiration and renewal have not yet been implemented.

### Testing and troubleshooting

Run `php digitickets/auth.test.php` to test key storage and error handling
without contacting DigiTickets or using real credentials. PHP is required on
the host for this command.

Authentication errors are printed without the response body or key. Check that
the credentials file exists, has the correct names and has been loaded by a
recreated container. A network/DNS error or non-200 DigiTickets response is
reported as a failure; the command does not save a key in that case. Do not
paste credentials, API keys or unredacted responses into logs or issue reports.

### Santa availability

DigiTickets' `GET /v2/sessions` endpoint accepts an `eventCatID` filter, as
well as `dateStart` and `dateEnd`. It requires the API key as a Bearer token.
For example, event `42858` returned sessions named "Santa Steam Trains: Standard
Seating" when queried for 2026–2027. Each session included `sessionID`, `date`,
`time`, `capacity`, `spacesSold`, `spacesReserved` and `spacesAvailable`.

The Santa information page (`/page/santasteamtrains`) and the unlinked
`/santa-availability-demo` route display December 2026 sessions. The demo is a
public URL, not access-controlled; Nginx asks search engines not to index it.
Both use the same-origin `GET /api/santa-availability` endpoint, which returns
only dates, times, availability labels and the last successful refresh time.

The endpoint combines standard seating (42858), quiet coach (80632) and private
compartments (43043) by date and departure time. The quiet coach only runs on
some departures. The percentage remaining is the sum of `spacesAvailable`
divided by the sum of `capacity`, multiplied by 100. A departure with missing
or invalid data in a returned session is shown as Unavailable; a missing
departure is shown as N/A. Invalid sessions and duplicate event sessions are
logged with the event category, departure and reason during a refresh. Inspect
them with `./compose.sh logs digitickets`; cached results do not log again.

The thresholds are configured in `digitickets/santa-availability.php`:
above 20% is Good, above 6% through 20% is Limited, and above zero through 6%
is Very Low. Zero available is Sold Out.

The Black Bun trains page (`/page/blackbuntrains`) uses the same table and
thresholds with its own `GET /api/blackbun-availability` endpoint and cache.
It combines categories 47426 (10:30), 47425 (12:30 and 14:30), 53693
(14:30), and 31384 (all three departures) on 30–31 December 2026 and 2–3
January 2027. Only sessions matching those dates and category departure times
are included.

Successful results are cached in the container for 30 minutes; a restart clears
the cache. A failed refresh returns an error rather than showing expired data,
and subsequent refresh attempts wait one minute before retrying.
The API key is never sent to the browser. The demo handles API pagination and
displays an error if DigiTickets cannot be reached.

Run `php digitickets/santa-availability.test.php` for the availability and
pagination tests, and `php digitickets/santa-availability-logging.test.php` for
logging tests. Run `php digitickets/blackbun-availability.test.php` for Black
Bun scheduling and availability tests, including its separate Standard tickets
and Dining experience tables. For local Vite development, recreate the DigiTickets
service to apply the port mapping, then start Vite:

```sh
./compose.sh up -d --force-recreate digitickets
npm run dev
```

Open `/santa-availability-demo` on the Vite server; Vite proxies the API
request to port 18080. To deploy the demo with the web container, rebuild the
site and recreate the services:

```sh
./compose.sh up -d --build bkrailway digitickets
```
