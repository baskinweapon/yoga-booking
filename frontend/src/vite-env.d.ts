/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** https://api.example.com — без слэша в конце */
  readonly VITE_API_URL?: string;
  /** Название студии в шапке */
  readonly VITE_STUDIO_NAME?: string;
  /** Только dev: id пользователя для `Authorization: dev <id>` вне Telegram */
  readonly VITE_DEV_USER_ID?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
