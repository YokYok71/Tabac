// Typed view of the owner-specific values in .env (see that file's header).
interface ImportMetaEnv {
  readonly VITE_SITE_URL: string;
  readonly VITE_CONTACT_EMAIL: string;
  readonly VITE_GDRIVE_CLIENT_ID: string;
  readonly VITE_DROPBOX_APP_KEY: string;
}
interface ImportMeta {
  readonly env: ImportMetaEnv;
}
