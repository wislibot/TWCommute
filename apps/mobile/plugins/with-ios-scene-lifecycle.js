/**
 * iOS 27 stops apps at launch unless they adopt the UIScene life cycle. Expo 57 ships the pieces
 * (ExpoAppSceneDelegate, ExpoReactNativeFactoryProvider) but its project template doesn't use them
 * yet; SDK 58's does. This plugin makes prebuild produce what the SDK 58 template has:
 * - AppDelegate provides the React Native factory and no longer creates the window or handles links;
 * - SceneDelegate (a subclass of ExpoAppSceneDelegate) creates the window, starts React Native and
 *   forwards URLs and user activities;
 * - Info.plist declares the scene configuration.
 * Remove this plugin when upgrading to SDK 58.
 */
const fs = require("node:fs");
const path = require("node:path");
const {
  IOSConfig,
  withAppDelegate,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins");

const SCENE_DELEGATE = `internal import Expo

@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  // Extension point for config plugins.
}
`;

/** Replaces `pattern` in `source`, or fails prebuild so a changed template isn't silently skipped. */
function replaceOnce(source, pattern, replacement, what) {
  if (!pattern.test(source)) throw new Error(`with-ios-scene-lifecycle: couldn't find ${what} in AppDelegate.swift`);
  return source.replace(pattern, replacement);
}

function patchAppDelegate(src) {
  if (src.includes("ExpoReactNativeFactoryProvider")) return src;
  let out = replaceOnce(
    src,
    /class AppDelegate: ExpoAppDelegate \{/,
    "class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {",
    "the AppDelegate class",
  );
  out = replaceOnce(
    out,
    /\n#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow[\s\S]*?#endif\n/,
    "\n    // SceneDelegate creates the window and starts React Native under the scene life cycle.\n",
    "the window setup",
  );
  out = replaceOnce(
    out,
    /\n\s*\/\/ Linking API[\s\S]*?\/\/ Universal Links[\s\S]*?return super\.application\(application, continue[^\n]*\n\s*\}\n/,
    "\n",
    "the link handlers",
  );
  return out;
}

module.exports = function withIosSceneLifecycle(config) {
  config = withAppDelegate(config, (c) => {
    if (c.modResults.language !== "swift") throw new Error("with-ios-scene-lifecycle: expected a Swift AppDelegate");
    c.modResults.contents = patchAppDelegate(c.modResults.contents);
    return c;
  });

  config = withInfoPlist(config, (c) => {
    c.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate",
          },
        ],
      },
    };
    return c;
  });

  config = withDangerousMod(config, [
    "ios",
    (c) => {
      const projectName = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
      fs.writeFileSync(path.join(c.modRequest.platformProjectRoot, projectName, "SceneDelegate.swift"), SCENE_DELEGATE);
      return c;
    },
  ]);

  config = withXcodeProject(config, (c) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(c.modRequest.projectRoot);
    const filepath = `${projectName}/SceneDelegate.swift`;
    if (!c.modResults.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({ filepath, groupName: projectName, project: c.modResults });
    }
    return c;
  });

  return config;
};
