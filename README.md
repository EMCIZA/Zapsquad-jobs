# ZapSquad Jobs

A phone app for ZapSquad job records, hosted free on GitHub Pages. Add it to your Home Screen and it works like an app, with no App Store.

After each job you record the customer, the units (brand, models, serials), before and after photos, and notes. The app saves the job on your phone straight away, even with no signal, then uploads it to your OneDrive when you're online. Each job gets its own folder in **OneDrive › Apps › ZapSquad Jobs › Jobs**, so you can open it on your computer in File Explorer and attach the PDF report to an email.

| Folder | What it is |
|---|---|
| `app/` | The app (plain HTML and JavaScript, no build step) |
| `app/config.js` | Where your Microsoft app ID goes |
| `.github/workflows/pages.yml` | Publishes the app to GitHub Pages |

## What's in each job folder on OneDrive

```
Jobs/
  2026-11-30 Petrie Jane Smith 4f2a/
    job.json        all the job details
    Photos/         every before, after and other photo
    Report.pdf      the PDF report, once you make it
```

## Setup

### 1. Turn on GitHub Pages

In this repository go to **Settings › Pages** and set **Source** to **GitHub Actions**. The app publishes to:

`https://emciza.github.io/Zapsquad-jobs/`

### 2. Register the app with Microsoft (about 5 minutes, free)

This lets the app ask you to sign in to OneDrive. It only gets access to its own folder (Apps › ZapSquad Jobs), not the rest of your OneDrive.

1. On a computer, go to **https://portal.azure.com** and sign in with the Microsoft account that has your OneDrive.
   - If it says you need a directory or a subscription, choose **Start free** / create a free Azure account. Microsoft may ask for a card to confirm who you are. App registration itself is free.
2. Search for **App registrations** and choose **New registration**.
3. Fill it in:
   - **Name:** `ZapSquad Jobs` (this becomes the folder name in OneDrive › Apps)
   - **Supported account types:** *Personal Microsoft accounts only*
   - **Redirect URI:** choose **Single-page application (SPA)** and enter `https://emciza.github.io/Zapsquad-jobs/`
4. Click **Register**, then copy the **Application (client) ID** from the Overview page.
5. Go to **API permissions › Add a permission › Microsoft Graph › Delegated permissions**, tick **Files.ReadWrite.AppFolder** and **offline_access**, and click **Add permissions**. (`User.Read` is usually there already.)
6. Paste the Application (client) ID into `app/config.js` between the quotes on the `clientId` line and commit. Or skip this and paste it into the app's Settings screen on each device.

If you registered with *work, school and personal accounts* instead, change `tenant: 'consumers'` to `tenant: 'common'` in `app/config.js`.

### 3. Put it on your iPhone

1. Open `https://emciza.github.io/Zapsquad-jobs/` in **Safari**.
2. Tap **Share › Add to Home Screen**.
3. Open it from the Home Screen, tap **Sign in to OneDrive**, and sign in.

Do the same on your computer's browser if you want to add or edit jobs there. Or just open the job folders in OneDrive.

## Day to day

- **New job:** customer, address, date, service, price, payment, each unit's brand, models and serials, and condition notes.
- **Photos:** tap **+ Before**, **+ After** or **+ Other** to take photos or pick them from your library or Files. With more than one unit you can tag photos to a unit.
- **Save job:** saves on the phone instantly. The top bar shows whether everything is on OneDrive or waiting to upload.
- **Make PDF report:** a report with every detail and photo (with date and time), your contact details and licence number. It saves into the job's OneDrive folder and opens the share sheet so you can email it or save it to Files.
- **Copy OneDrive link:** a view-only link to the report you can paste into an email or text.
- **Settings › Load jobs from OneDrive:** brings jobs onto a new phone or computer.
- **Settings › Free up phone space:** removes uploaded photos from the phone. They reload from OneDrive when you open the job.

## Good to know

- Microsoft keeps you signed in for about a day at a time in a web app, so you may need to tap **Sign in to OneDrive** now and then. Jobs you save while signed out stay on the phone and upload after you sign in.
- Your customer details and photos only ever go to your phone and your OneDrive. Nothing is stored on GitHub.
- The Application (client) ID isn't a password. It only tells Microsoft which app is asking, and every sign-in still needs your own Microsoft account.
