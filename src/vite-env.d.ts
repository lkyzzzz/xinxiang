/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 外部情绪分析服务地址；留空时开发环境用本地 /api/analyze，构建产物视为未接入 */
  readonly VITE_ANALYZE_ENDPOINT?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
