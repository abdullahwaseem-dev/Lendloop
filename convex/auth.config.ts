// Clerk is the identity provider. In the Clerk dashboard create a JWT
// template named "convex" (there is a Convex preset), then set
// CLERK_JWT_ISSUER_DOMAIN in the Convex dashboard environment variables
// to your Clerk Frontend API URL, e.g. https://your-app.clerk.accounts.dev
export default {
  providers: [
    {
      domain: process.env.CLERK_JWT_ISSUER_DOMAIN,
      applicationID: "convex",
    },
  ],
};
