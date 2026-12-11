---
layout: post
title: How I Debloated My Hisense Android TV
permalink: /debloating-my-hisense-android-tv/
description: "Using ADB and Projectivy to get rid of a sponsored Home screen, turn off viewing recognition, and recover 230 MiB on a Hisense HiSmartTV A4."
comments: true
---

The Home button on my TV took me to a screen with a big sponsored banner. I wanted it to take me straight to my apps. The TV was also complaining about storage, and I was curious how much of its space went to the stuff I never opened.

My set is a **Hisense HiSmartTV A4** (`xiaoyushan`) running Android TV 11, build `RTT2.221108.001`, firmware increment `00.00.02.08`. CleanYourTV already has an entry for this model. I used it to identify packages and checked them against my TV. I've sent back a [firmware-specific update to the existing CleanYourTV entry](https://github.com/Gathin23/cleanyourtv/pull/4923). [CleanYourTV device list](https://github.com/Gathin23/cleanyourtv/blob/main/examples/hisense-hismarttv-a4-android11/debloat.txt)

## Getting Home to open Projectivy

I already had [Projectivy Launcher](https://github.com/spocky/miproja1) installed. I'd tried its accessibility-based Home override twice. Both times, scrolling in SmartTube Beta got slow enough that I turned it off. I wanted to see whether Android could open Projectivy directly.

With ADB connected to my TV on the local network, I ran this from my Mac. On this firmware, USB debugging makes the TV listen for ADB on TCP port 5555. The TV has to authorize the computer.

```sh
tv='<TV-IP>:5555'
adb connect "$tv"
adb -s "$tv" shell getprop ro.product.device
adb -s "$tv" shell getprop ro.build.version.incremental
adb -s "$tv" shell cmd package set-home-activity --user 0 \
  com.spocky.projengmenu/.ui.home.MainActivity
```

Android returned `Success` and listed Projectivy as the Home role holder. Pressing Home still took me to Google Home. I opened Projectivy directly to confirm it worked, then disabled Google's stock launcher for my user.

```sh
adb -s "$tv" shell am start -W \
  -n com.spocky.projengmenu/.ui.home.MainActivity
adb -s "$tv" shell pm disable-user --user 0 com.google.android.tvlauncher
adb -s "$tv" shell input keyevent KEYCODE_HOME
```

This time, Home opened Projectivy. Its accessibility service is off, and SmartTube Beta scrolling feels normal again. The version I checked was 32.93. That's my experience on this TV. I didn't record frame timings on the earlier attempts.

The trade-off on this model is the remote's **Input** button. Google Home supplied the input picker, and Android stopped finding a handler for that popup after the switch. All seven hardware inputs still appeared in Android's registry. I don't use that button, so I was happy with the trade. After a restart, the TV opened Projectivy, Wi-Fi came back, and ADB reported the same set of disabled packages.

To put Google Home back on this build, restore the package before selecting it as Home:

```sh
adb -s "$tv" shell pm default-state --user 0 com.google.android.tvlauncher
adb -s "$tv" shell cmd package set-home-activity --user 0 \
  com.google.android.tvlauncher/.MainActivity
```

## Turning off features I never use

The main privacy change was disabling Hisense's Enhanced Viewing package, `com.hisense.evservice`. Hisense describes it as automatic content recognition, which can match signatures derived from on-screen content. Afterward, the TV's own `acr_service_enable` setting read `0`. The separate **Product Improvement** checkbox in **About → Legal information → EULA & Privacy** was already unchecked. [Hisense Enhanced Viewing notice](https://www.hisense-usa.com/compliance/android-enhanced-viewing-service-) · [Hisense Product Improvement notice](https://www.hisense-usa.com/compliance/android-product-improvement-%282023%29)

I also turned off Hisense push messages, Google TV recommendations, partner app setup, and unused bundled apps such as Pandora and Play Games. I don't use voice control, so I disabled Alexa and Google Assistant. Device Assistant, Hisense's cleaner, had its own boot receiver. That receiver disappeared after I disabled the package.

Each package change used `pm disable-user --user 0 PACKAGE`. The APK and its data stay installed, and `pm default-state --user 0 PACKAGE` reverses the change when the package started in its default state. My choices depended on what I use. The [device list](https://github.com/Gathin23/cleanyourtv/blob/main/examples/hisense-hismarttv-a4-android11/debloat.txt) describes the input, remote, and update packages worth keeping.

Google **Usage & Diagnostics** was already off. I deleted the TV's advertising ID in **Settings → Device Preferences → About → Legal information → Ads**. The TV still uses my router for DNS. A DNS filter could catch some separate analytics hosts, while the streaming service's own account settings govern its saved watch history. [Android TV ad settings](https://support.google.com/androidtv/answer/10012572) · [YouTube watch-history controls](https://support.google.com/youtube/answer/95725)

## The disk space was somewhere else

When I checked the storage complaint, Android's storage monitor said `NORMAL` and the writable partition had about **1.30 GiB free out of 4.05 GiB**. I never caught the warning with its sender, so I still don't know what triggered it. The live numbers answered a different question. Where could I actually get space back?

| What I removed | Space recovered |
| --- | ---: |
| Four leftover APK installers from Downloads, after verifying copies on my Mac | 77.4 MiB |
| Kodi's artwork cache and texture database, after verifying a separate backup | 152.8 MiB |
| **Total measured with `df -k /data`** | **230.2 MiB** |

Kodi was the biggest app in Android's storage snapshot at about 448 MiB, including its data. The artwork cache alone held 1,899 thumbnail files. I stopped Kodi and backed up the thumbnails and `Textures13.db` together before clearing them. The library databases and settings still matched their original checksums. Kodi can rebuild artwork from its existing sources when I open it. [Kodi artwork cache documentation](https://kodi.wiki/view/Artwork/Cache)

I ended up with about **1.53 GiB free** and a Home screen that takes me straight to the apps I use. The launcher switch fixed the thing I noticed every time I turned on the TV. The forgotten installers and cached artwork were where the disk space came from.

If you're trying this on the same model, compare firmware increments, keep the undo commands handy, and turn debugging off on the TV when you're finished testing. [CleanYourTV ADB guidance](https://github.com/Gathin23/cleanyourtv/blob/main/docs/faq.md#isnt-adb-access-a-security-hole)
