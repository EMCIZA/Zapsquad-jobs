// ZapSquad Jobs settings.
// Paste the "Application (client) ID" from your Microsoft app registration between the quotes.
// It is not a password: it only tells Microsoft which app is asking. Your OneDrive stays behind your own Microsoft sign-in.
window.ZS_CONFIG = {
  clientId: '',
  // Personal Microsoft account (outlook.com, hotmail, live). Use 'common' if you registered for work and personal accounts.
  tenant: 'consumers',
  // Folder name inside OneDrive > Apps > (your app name) where jobs are saved.
  jobsFolder: 'Jobs'
};
