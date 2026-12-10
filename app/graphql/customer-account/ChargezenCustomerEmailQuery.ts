// Customer Account API: the signed-in shopper's email, used to find their Chargezen customer.
// It lives under app/graphql/customer-account/ so Hydrogen codegen checks it against the
// Customer Account API schema (see .graphqlrc.ts in the Hydrogen skeleton).
// https://shopify.dev/docs/api/customer/latest/objects/Customer
export const CHARGEZEN_CUSTOMER_EMAIL_QUERY = `#graphql
  query ChargezenCustomerEmail {
    customer {
      emailAddress {
        emailAddress
      }
    }
  }
` as const;
