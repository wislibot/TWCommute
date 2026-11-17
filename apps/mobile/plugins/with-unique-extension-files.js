/**
 * expo-sharing and expo-widgets each add an app extension with its own "Info.plist". Both create
 * the extension's group with the xcode library's addPbxGroup, which reuses any file reference that
 * has the same path, so the second extension's group points at the first one's Info.plist entry.
 * Xcode then refuses to open the project ("is a member of more than one group"). This plugin gives
 * every group its own file reference. Remove it once either plugin stops sharing references.
 */
const { withXcodeProject } = require("expo/config-plugins");

function withUniqueExtensionFiles(config) {
  return withXcodeProject(config, (cfg) => {
    const project = cfg.modResults;
    const objects = project.hash.project.objects;
    const groups = objects.PBXGroup;
    const refs = objects.PBXFileReference;
    const owner = new Map();
    for (const [groupId, group] of Object.entries(groups)) {
      if (typeof group !== "object" || !group.children) continue;
      group.children = group.children.map((child) => {
        if (!refs[child.value] || typeof refs[child.value] !== "object") return child;
        if (!owner.has(child.value)) {
          owner.set(child.value, groupId);
          return child;
        }
        // Already in another group: this group gets its own copy of the reference.
        const id = project.generateUuid();
        refs[id] = { ...refs[child.value] };
        refs[`${id}_comment`] = refs[`${child.value}_comment`];
        return { value: id, comment: child.comment };
      });
    }
    return cfg;
  });
}

module.exports = withUniqueExtensionFiles;
