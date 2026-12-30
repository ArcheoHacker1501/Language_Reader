#!/usr/bin/env python3
"""Writes ios/LanguageReader.xcodeproj/project.pbxproj.

The project is small and fixed (two Swift files, the asset catalogue and a folder reference to
core/www), so it is generated from this description rather than edited by hand. Run it again
after changing the list of files:  python3 tools/make-ios-project.py
"""
import os

def oid(n):
    return 'A1B2C3D4E5F60718293A%04X' % n

SOURCES = ['LanguageReaderApp.swift', 'ReaderViewController.swift']
ID = {
    'app': oid(0x10), 'assets': oid(0x13), 'www': oid(0x14), 'plist': oid(0x15),
    'frameworks': oid(0x20), 'main': oid(0x30), 'group': oid(0x31), 'products': oid(0x32),
    'target': oid(0x40), 'project': oid(0x41), 'sources': oid(0x50), 'resources': oid(0x51),
    'targetConfigs': oid(0x60), 'projectConfigs': oid(0x61),
    'projDebug': oid(0x70), 'projRelease': oid(0x71), 'tgtDebug': oid(0x72), 'tgtRelease': oid(0x73),
    'bfAssets': oid(0x03), 'bfWww': oid(0x04),
}
src_ref = {name: oid(0x100 + i) for i, name in enumerate(SOURCES)}
src_bf = {name: oid(0x200 + i) for i, name in enumerate(SOURCES)}

def settings(d, indent='\t\t\t\t'):
    out = []
    for k in sorted(d):
        v = d[k]
        if isinstance(v, (list, tuple)):
            out.append('%s%s = (\n%s%s);' % (indent, k, ''.join('%s\t%s,\n' % (indent, x) for x in v), indent))
        else:
            out.append('%s%s = %s;' % (indent, k, v))
    return '\n'.join(out)

common = {
    'ALWAYS_SEARCH_USER_PATHS': 'NO', 'CLANG_ANALYZER_NONNULL': 'YES', 'CLANG_ENABLE_MODULES': 'YES',
    'CLANG_ENABLE_OBJC_ARC': 'YES', 'COPY_PHASE_STRIP': 'NO', 'ENABLE_STRICT_OBJC_MSGSEND': 'YES',
    'GCC_NO_COMMON_BLOCKS': 'YES', 'IPHONEOS_DEPLOYMENT_TARGET': '15.0', 'SDKROOT': 'iphoneos',
    'SWIFT_VERSION': '5.0',
}
proj_debug = dict(common, DEBUG_INFORMATION_FORMAT='dwarf', ENABLE_TESTABILITY='YES', GCC_DYNAMIC_NO_PIC='NO',
                  GCC_OPTIMIZATION_LEVEL='0', GCC_PREPROCESSOR_DEFINITIONS=['"DEBUG=1"', '"$(inherited)"'],
                  ONLY_ACTIVE_ARCH='YES', SWIFT_ACTIVE_COMPILATION_CONDITIONS='DEBUG', SWIFT_OPTIMIZATION_LEVEL='"-Onone"')
proj_release = dict(common, DEBUG_INFORMATION_FORMAT='"dwarf-with-dsym"', ENABLE_NS_ASSERTIONS='NO',
                    SWIFT_COMPILATION_MODE='wholemodule', SWIFT_OPTIMIZATION_LEVEL='"-O"', VALIDATE_PRODUCT='YES')
target = {
    'ASSETCATALOG_COMPILER_APPICON_NAME': 'AppIcon', 'CODE_SIGN_STYLE': 'Automatic', 'CURRENT_PROJECT_VERSION': '3',
    'DEVELOPMENT_TEAM': '""', 'GENERATE_INFOPLIST_FILE': 'NO', 'INFOPLIST_FILE': 'LanguageReader/Info.plist',
    'LD_RUNPATH_SEARCH_PATHS': ['"$(inherited)"', '"@executable_path/Frameworks"'], 'MARKETING_VERSION': '3.0.0',
    'PRODUCT_BUNDLE_IDENTIFIER': 'app.languagereader', 'PRODUCT_NAME': '"$(TARGET_NAME)"',
    'SUPPORTS_MACCATALYST': 'NO', 'SWIFT_EMIT_LOC_STRINGS': 'YES', 'TARGETED_DEVICE_FAMILY': '"1,2"',
}

L = []
A = L.append
A('// !$*UTF8*$!')
A('{')
A('\tarchiveVersion = 1;')
A('\tclasses = {\n\t};')
A('\tobjectVersion = 56;')
A('\tobjects = {')
A('')
A('/* Begin PBXBuildFile section */')
for n in SOURCES:
    A('\t\t%s /* %s in Sources */ = {isa = PBXBuildFile; fileRef = %s /* %s */; };' % (src_bf[n], n, src_ref[n], n))
A('\t\t%s /* Assets.xcassets in Resources */ = {isa = PBXBuildFile; fileRef = %s /* Assets.xcassets */; };' % (ID['bfAssets'], ID['assets']))
A('\t\t%s /* www in Resources */ = {isa = PBXBuildFile; fileRef = %s /* www */; };' % (ID['bfWww'], ID['www']))
A('/* End PBXBuildFile section */')
A('')
A('/* Begin PBXFileReference section */')
A('\t\t%s /* LanguageReader.app */ = {isa = PBXFileReference; explicitFileType = wrapper.application; includeInIndex = 0; path = LanguageReader.app; sourceTree = BUILT_PRODUCTS_DIR; };' % ID['app'])
for n in SOURCES:
    A('\t\t%s /* %s */ = {isa = PBXFileReference; lastKnownFileType = sourcecode.swift; path = %s; sourceTree = "<group>"; };' % (src_ref[n], n, n))
A('\t\t%s /* Assets.xcassets */ = {isa = PBXFileReference; lastKnownFileType = folder.assetcatalog; path = Assets.xcassets; sourceTree = "<group>"; };' % ID['assets'])
A('\t\t%s /* www */ = {isa = PBXFileReference; lastKnownFileType = folder; name = www; path = ../core/www; sourceTree = SOURCE_ROOT; };' % ID['www'])
A('\t\t%s /* Info.plist */ = {isa = PBXFileReference; lastKnownFileType = text.plist.xml; path = Info.plist; sourceTree = "<group>"; };' % ID['plist'])
A('/* End PBXFileReference section */')
A('')
A('/* Begin PBXFrameworksBuildPhase section */')
A('\t\t%s /* Frameworks */ = {\n\t\t\tisa = PBXFrameworksBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};' % ID['frameworks'])
A('/* End PBXFrameworksBuildPhase section */')
A('')
A('/* Begin PBXGroup section */')
A('\t\t%s = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t%s /* LanguageReader */,\n\t\t\t\t%s /* www */,\n\t\t\t\t%s /* Products */,\n\t\t\t);\n\t\t\tsourceTree = "<group>";\n\t\t};' % (ID['main'], ID['group'], ID['www'], ID['products']))
kids = ''.join('\t\t\t\t%s /* %s */,\n' % (src_ref[n], n) for n in SOURCES)
kids += '\t\t\t\t%s /* Assets.xcassets */,\n\t\t\t\t%s /* Info.plist */,\n' % (ID['assets'], ID['plist'])
A('\t\t%s /* LanguageReader */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n%s\t\t\t);\n\t\t\tpath = LanguageReader;\n\t\t\tsourceTree = "<group>";\n\t\t};' % (ID['group'], kids))
A('\t\t%s /* Products */ = {\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n\t\t\t\t%s /* LanguageReader.app */,\n\t\t\t);\n\t\t\tname = Products;\n\t\t\tsourceTree = "<group>";\n\t\t};' % (ID['products'], ID['app']))
A('/* End PBXGroup section */')
A('')
A('/* Begin PBXNativeTarget section */')
A('\t\t%s /* LanguageReader */ = {\n\t\t\tisa = PBXNativeTarget;\n\t\t\tbuildConfigurationList = %s /* Build configuration list for PBXNativeTarget "LanguageReader" */;\n\t\t\tbuildPhases = (\n\t\t\t\t%s /* Sources */,\n\t\t\t\t%s /* Frameworks */,\n\t\t\t\t%s /* Resources */,\n\t\t\t);\n\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n\t\t\t);\n\t\t\tname = LanguageReader;\n\t\t\tproductName = LanguageReader;\n\t\t\tproductReference = %s /* LanguageReader.app */;\n\t\t\tproductType = "com.apple.product-type.application";\n\t\t};' % (ID['target'], ID['targetConfigs'], ID['sources'], ID['frameworks'], ID['resources'], ID['app']))
A('/* End PBXNativeTarget section */')
A('')
A('/* Begin PBXProject section */')
A('\t\t%s /* Project object */ = {\n\t\t\tisa = PBXProject;\n\t\t\tattributes = {\n\t\t\t\tBuildIndependentTargetsInParallel = 1;\n\t\t\t\tLastSwiftUpdateCheck = 1500;\n\t\t\t\tLastUpgradeCheck = 1500;\n\t\t\t\tTargetAttributes = {\n\t\t\t\t\t%s = {\n\t\t\t\t\t\tCreatedOnToolsVersion = 15.0;\n\t\t\t\t\t};\n\t\t\t\t};\n\t\t\t};\n\t\t\tbuildConfigurationList = %s /* Build configuration list for PBXProject "LanguageReader" */;\n\t\t\tcompatibilityVersion = "Xcode 14.0";\n\t\t\tdevelopmentRegion = en;\n\t\t\thasScannedForEncodings = 0;\n\t\t\tknownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t);\n\t\t\tmainGroup = %s;\n\t\t\tproductRefGroup = %s /* Products */;\n\t\t\tprojectDirPath = "";\n\t\t\tprojectRoot = "";\n\t\t\ttargets = (\n\t\t\t\t%s /* LanguageReader */,\n\t\t\t);\n\t\t};' % (ID['project'], ID['target'], ID['projectConfigs'], ID['main'], ID['products'], ID['target']))
A('/* End PBXProject section */')
A('')
A('/* Begin PBXResourcesBuildPhase section */')
A('\t\t%s /* Resources */ = {\n\t\t\tisa = PBXResourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t\t%s /* Assets.xcassets in Resources */,\n\t\t\t\t%s /* www in Resources */,\n\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};' % (ID['resources'], ID['bfAssets'], ID['bfWww']))
A('/* End PBXResourcesBuildPhase section */')
A('')
A('/* Begin PBXSourcesBuildPhase section */')
A('\t\t%s /* Sources */ = {\n\t\t\tisa = PBXSourcesBuildPhase;\n\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n%s\t\t\t);\n\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t};' % (ID['sources'], ''.join('\t\t\t\t%s /* %s in Sources */,\n' % (src_bf[n], n) for n in SOURCES)))
A('/* End PBXSourcesBuildPhase section */')
A('')
A('/* Begin XCBuildConfiguration section */')
for key, name, st in (('projDebug', 'Debug', proj_debug), ('projRelease', 'Release', proj_release), ('tgtDebug', 'Debug', target), ('tgtRelease', 'Release', target)):
    A('\t\t%s /* %s */ = {\n\t\t\tisa = XCBuildConfiguration;\n\t\t\tbuildSettings = {\n%s\n\t\t\t};\n\t\t\tname = %s;\n\t\t};' % (ID[key], name, settings(st), name))
A('/* End XCBuildConfiguration section */')
A('')
A('/* Begin XCConfigurationList section */')
for key, label, a, b in (('projectConfigs', 'PBXProject', 'projDebug', 'projRelease'), ('targetConfigs', 'PBXNativeTarget', 'tgtDebug', 'tgtRelease')):
    A('\t\t%s /* Build configuration list for %s "LanguageReader" */ = {\n\t\t\tisa = XCConfigurationList;\n\t\t\tbuildConfigurations = (\n\t\t\t\t%s /* Debug */,\n\t\t\t\t%s /* Release */,\n\t\t\t);\n\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t};' % (ID[key], label, ID[a], ID[b]))
A('/* End XCConfigurationList section */')
A('\t};')
A('\trootObject = %s /* Project object */;' % ID['project'])
A('}')

here = os.path.dirname(os.path.abspath(__file__))
out = os.path.join(here, '..', 'ios', 'LanguageReader.xcodeproj', 'project.pbxproj')
os.makedirs(os.path.dirname(out), exist_ok=True)
with open(out, 'w', encoding='utf-8') as f:
    f.write('\n'.join(L) + '\n')
print('wrote', os.path.normpath(out))
