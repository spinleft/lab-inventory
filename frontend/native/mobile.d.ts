// A web-only package can be built without the Rust toolchain which generates
// native declarations. Only the mobile save path imports this module.
declare module "nsh-extra" {
  export const Share: {
    show(options: { files: string[]; title: string }): Promise<{ action: "shared" | "dismissed" }>;
  };
}
