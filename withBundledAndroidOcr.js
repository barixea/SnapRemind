const { withProjectBuildGradle } = require('expo/config-plugins');

const bundledOcr = `
// Bundle the Latin-script model so a fresh install can scan even while offline.
subprojects { nativeProject ->
    if (nativeProject.name == 'expo-text-extractor') {
        nativeProject.configurations.configureEach {
            withDependencies { dependencies ->
                def playServicesOcr = dependencies.find {
                    it.group == 'com.google.android.gms' && it.name == 'play-services-mlkit-text-recognition'
                }
                if (playServicesOcr != null) {
                    dependencies.remove(playServicesOcr)
                    dependencies.add(nativeProject.dependencies.create('com.google.mlkit:text-recognition:16.0.1'))
                }
            }
        }
    }
}
`;

module.exports = function withBundledAndroidOcr(config) {
  return withProjectBuildGradle(config, (gradleConfig) => {
    if (gradleConfig.modResults.language !== 'groovy') {
      throw new Error('SnapRemind expects a Groovy Android build.gradle to bundle the OCR model.');
    }
    if (!gradleConfig.modResults.contents.includes(bundledOcr)) {
      gradleConfig.modResults.contents += bundledOcr;
    }
    return gradleConfig;
  });
};
