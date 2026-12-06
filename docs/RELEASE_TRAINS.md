# Release versions

Players share the permanent [download page](https://cnkpro.github.io/goblinworks/). The desktop checks the public repository and downloads the ZIP for its own platform. On normal quit or an explicit restart the installer replaces the application. Opening the updated app refreshes the connected addon. The player's market choice, factory profile and SavedVariables live outside the application bundle.

## Moving from the internal alphas to launch

The historical tag `v1.0.0` already exists. The published Alpha 1.3 package is `1.3.0-alpha.1`. Reusing the historical tag would break old links. An ordinary numeric comparison would rank the official 1.0.0 below the internal alphas.

Alpha 1.4 ships the compatibility bridge as `v1.3.0-alpha.2`. Alpha 1.5 uses `v1.3.0-alpha.4`. The prior internal roadmap used increasing numeric prerelease suffixes. Alpha 1.5 is now feature-frozen. The product owner must approve the Beta 1 version and update audience before tagging. [Current release gate](../agents/developer/HANDOFF.md#releasing-a-candidate) A desktop with the earlier prerelease updater first receives a higher legacy build and then discovers official releases on a subsequent check. Original builds without automatic updates need one manual installation.

For the official launch, set the package version to `1.0.0`, set the package field `goblinworksReleaseTrain` to `official`, update the lockfile, addon TOC and all share-page links, then tag the tested commit `official-v1.0.0`. Use the same namespace for subsequent official versions. Repo CI checks tag-to-package identity, builds all three archives, exercises native installation, publishes SHA-256 checksums, and verifies the download links. Keep the final alpha bridge available.

Only a published, stable official tag with matching platform assets and checksums can take precedence over a legacy tag. Once installed, the official train follows increasing official versions exclusively. Build hashes verify download integrity against this repository's release metadata. Protect repository publishing access.
