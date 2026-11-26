// Google OAuth OIDC JWT verification (sole supported login provider).
// Reads GOOGLE_CLIENT_ID directly from Convex Dashboard Environment Variables.
// Replace CHANGE_ME_GOOGLE_WEB_CLIENT_ID with your real Google Web Client ID
// in Convex Dashboard to activate live Google Sign-In automatically.
export default {
  providers: [
    {
      domain: "https://accounts.google.com",
      applicationID: process.env.GOOGLE_CLIENT_ID!,
    },
  ],
};
