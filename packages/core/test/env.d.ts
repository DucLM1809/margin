// Vite serves `?url` imports as the asset's URL.
declare module "*?url" {
  const url: string;
  export default url;
}
