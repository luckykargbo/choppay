// Google OAuth OIDC JWT verification (sole supported login provider).
// Once you create your Google OAuth Web Client ID in Google Cloud Console:
// 1. Set it securely in Convex:
//      npx convex env set GOOGLE_CLIENT_ID <your-real-google-web-client-id>
// 2. Uncomment the provider entry below and run `npx convex dev --once`.
// Never fabricate a placeholder Client ID.
export default {
  providers: [
    // {
    //   domain: "https://accounts.google.com",
    //   applicationID: process.env.GOOGLE_CLIENT_ID!,
    // },
  ],
};
