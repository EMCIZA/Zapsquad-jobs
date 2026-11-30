# ZapSquad Jobs

A phone app for ZapSquad job records, hosted free on GitHub Pages. Add it to your Home Screen and it works like an app, with no App Store.

After each job you record the customer, the units (brand, models, serials), before and after photos, and notes. The app saves the job on your phone straight away, even with no signal, then uploads it to your Google Drive when you're online. Each job gets its own folder in **Google Drive › ZapSquad Jobs**, so you can open it on your computer at drive.google.com and attach the PDF report to an email.

| Folder | What it is |
|---|---|
| `app/` | The app (plain HTML and JavaScript, no build step) |
| `app/config.js` | Where your Google Client ID goes |
| `.github/workflows/pages.yml` | Publishes the app to GitHub Pages |

## What's in each job folder on Google Drive

```
ZapSquad Jobs/
  2026-11-30 Petrie Jane Smith 4f2a/
    job.json        all the job details
    Photos/         every before, after and other photo
    Report.pdf      the PDF report, once you make it
```

The app can only see files it created itself. It can't read anything else in your Google Drive.

## Setup

### 1. GitHub Pages (already done)

**Settings › Pages › Source** is set to **GitHub Actions**. The app is at:

`https://emciza.github.io/Zapsquad-jobs/`

### 2. Register the app with Google (about 10 minutes, free)

Do this on a computer, signed in with your work Gmail.

1. Go to **https://console.cloud.google.com** and accept the terms if asked.
2. At the top, click the project picker › **New project**. Name it `ZapSquad Jobs` and click **Create**. Make sure it's selected.
3. Search for **Google Drive API** at the top, open it, and click **Enable**.
4. Go to **APIs & Services › OAuth consent screen** (it may be called **Google Auth Platform**) and click **Get started**:
   - **App name:** `ZapSquad Jobs`, **User support email:** your Gmail
   - **Audience:** **External**
   - **Contact email:** your Gmail, then agree and **Create**
5. Under **Audience**, add your Gmail as a **Test user**, or click **Publish app**. (The app only asks for its own files, so publishing needs no review from Google.)
6. Go to **Clients** (or **Credentials › Create credentials › OAuth client ID**):
   - **Application type:** Web application, **Name:** `ZapSquad Jobs`
   - **Authorised JavaScript origins:** `https://emciza.github.io`
   - **Authorised redirect URIs:** `https://emciza.github.io/Zapsquad-jobs/` (capital Z, with the slash at the end)
   - Click **Create** and copy the **Client ID**. It ends in `.apps.googleusercontent.com`.
7. Paste the Client ID into `app/config.js` between the quotes and commit. Or paste it into the app's **Settings** screen on each device.

### 3. API key for the customer QR pages (2 minutes)

The page customers see when they scan a unit's sticker reads that unit's shared record from your Drive. It needs a public "API key".

1. In the same Google Cloud project, go to **APIs & Services › Credentials › Create credentials › API key**.
2. Click the new key to edit it:
   - **Application restrictions:** Websites, and add `https://emciza.github.io/*`
   - **API restrictions:** Restrict key, and tick **Google Drive API**
   - Click **Save**.
3. Copy the key into `app/config.js` on the `apiKey` line and commit.

The key is meant to be public. It only lets pages on your GitHub site read the unit records and photos you've shared, and nothing else in your Drive.

### 4. Put it on your iPhone

1. Open `https://emciza.github.io/Zapsquad-jobs/` in **Safari**.
2. Tap **Share › Add to Home Screen**.
3. Open it from the Home Screen, tap **Connect Google Drive**, and choose your work Gmail.
4. If Google says the app hasn't been verified, tap **Advanced › Go to ZapSquad Jobs**. That's normal for your own private app.

Do the same in your computer's browser if you want to add or edit jobs there, or just open the folders in Google Drive.

## Day to day

- **New job:** customer, address, date, service, price, payment, each unit's brand, models and serials, and condition notes.
- **Photos:** tap **+ Before**, **+ After** or **+ Other** to take photos or pick them from your library or Files. With more than one unit you can tag photos to a unit.
- **Save job:** saves on the phone instantly. The top bar shows whether everything is on Google Drive or waiting to upload.
- **Make PDF report:** a report with every detail and photo (with date and time), your contact details and licence number. It saves into the job's Drive folder and opens the share sheet so you can email it or save it to Files.
- **Copy Drive link:** a view-only link to the report you can paste into an email or text.
- **Settings › Load jobs from Google Drive:** brings jobs onto a new phone or computer.
- **Settings › Free up phone space:** removes uploaded photos from the phone. They reload from Google Drive when you open the job.

## QR stickers on units

- On a unit, tap **Make QR sticker**. Pick the label size, then **Print or share** and choose your label printer's app (or **Save image** and print from Photos).
- Stick it on the side of the indoor unit. When the customer scans it with their phone camera they see that unit's page: brand, models and serials, next service due, a **Book next service** button, every service with what you did, found and recommend, and the before and after photos.
- The customer page never shows customer names, phone numbers, addresses or prices.
- Next time, tap **Scan existing sticker** on the unit in the new job. The unit's details fill in and the new service adds to its history. The sticker never needs replacing.
- Set **Next service in** (6, 12, 18 or 24 months) on each unit. The due date counts from the job date.
- Unit records live in **Google Drive › ZapSquad Jobs › Unit QR pages**, shared as "anyone with the link". Before and after photos of a unit with a sticker are shared the same way.

## Good to know

- Google keeps a web app connected for about an hour at a time. When it runs out, the app shows **Connect Google Drive**; one tap reconnects. Jobs you save meanwhile stay on the phone and upload after you reconnect.
- Your customer details and photos only go to your phone and your Google Drive. Nothing is stored on GitHub.
- The Client ID isn't a password. It only tells Google which app is asking, and every connection still needs your own Google sign-in.
