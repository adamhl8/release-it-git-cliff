import { bundle, prepare } from "@adamhl8/configs/bask"

export * from "@adamhl8/configs/bask"

// Build before `prepare` because release-it loads this plugin from `dist/` through the `file:.` self-install.
prepare.before(bundle)
