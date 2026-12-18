/* BERMO TRACKER cloud settings.
   Empty values = accounts are OFF and the app works as a single-browser
   tracker, exactly as before. To turn accounts on, fill in the two values
   from the Supabase project named bermo-tracker (Project Settings, API).
   The anon key is meant to be public: every table is protected by row
   level security. NEVER put the service_role key here or anywhere in
   this repo. */
window.BERMO_CLOUD = {
  url: "",
  anonKey: "",
  // The ChatGPT link runs on a Netlify function. Anywhere else (Vercel)
  // that function does not exist, so the card is hidden instead of broken.
  hideGpt: !/netlify\.app$|^localhost$|^127\.0\.0\.1$/.test(location.hostname)
};
