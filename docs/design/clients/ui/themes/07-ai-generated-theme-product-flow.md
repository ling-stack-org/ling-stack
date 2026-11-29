# AI generated theme product process (discontinued)

## Goal

The current product decision has been changed to only provide official built-in themes; Theme Studio / Quick Theme generation entrance is no longer a product capability. This document is only retained for historical design reference and cannot be used as a basis for current development.

Allows users to generate installable `.ling-theme` by uploading images or descriptions while keeping the Theme Pack passed
Validated packets that do not allow model-generated CSS, JavaScript, HTML, selectors, or business state to enter production.

This design supports three explicit modes: Quick, Generative, and Advanced. Three modes share Theme Compiler,
The security verification, preview and installation processes differ only in the granularity of AI calls and user control.

Related docs:

- [Immersive Theme and Presentation Profile](01-standalone-theme-package-product-model.md)
- [Theme resource import and security](05-theme-asset-import-and-security.md)
- [Boundary between Theme Compiler and AI Provider](../architecture/07-theme-registry-and-runtime-switching.md)
- [Theme Studio and Build Preview](../components/05-icons-and-theme-controls.md)
- [AI Topic and Cross-Platform Acceptance Matrix](../migration/README.md)

## Function IDs

```text
UI-THEME-GENERATE-QUICK-001     Quick local image-to-theme flow
UI-THEME-GENERATE-STANDARD-001  Image model generation flow
UI-THEME-GENERATE-ADVANCED-001  Planner plus image model flow
UI-THEME-GENERATE-RIGHTS-001    Asset and likeness rights confirmation
UI-THEME-GENERATE-RECOVERY-001  Step-level retry, cancel and draft recovery
```

## Capability Model

The product relies on capability roles and does not mandate two different models:

```ts
export interface ThemePlannerCapability {
  readonly acceptsImages: true;
  readonly structuredOutput: true;
  readonly produceThemePlan: (input: ThemePlannerInput) => Promise<ThemePlanCandidate>;
}

export interface ThemeArtworkCapability {
  readonly generateImage: true;
  readonly acceptsReferenceImages: boolean;
  readonly editImage?: boolean;
  readonly supportedAspectRatios: readonly string[];
}
```

- A multimodal model can assume two roles if it meets both planning and mapping capabilities.
- Ordinary text models cannot analyze uploaded images unless there are local image analysis results as structured input.
- The image model is only responsible for generating/editing artwork and is not responsible for outputting the final manifest.
- Quick mode does not require any models.
- Model selection comes from Model Workbench configured models with matching capabilities, without guessing capabilities by model name.

## Shared Product Flow

```text
Select mode and source
  -> validate source and rights
  -> local image analysis
  -> optional AI plan
  -> optional artwork generation
  -> deterministic Theme Compiler
  -> contrast and security verification
  -> multi-surface preview
  -> user confirms
  -> publish .ling-theme atomically
  -> optionally apply
```

Each step has its own state and error owner. After failure, try again from the current step. Do not re-execute the steps that have succeeded and the input has not changed.
Expensive step.

## Mode 1: Quick mode

### User Intent

The user already has a clean background and wants to quickly get a coordinated theme without calling external models.

### Required Inputs

- A PNG, JPEG or WebP.
- Topic name.
- `colorScheme`, suggested by local analysis by default, user must be able to change to light or dark.
- Presentation Profile, by default recommended based on pictures and contrast.

### Pipeline

1. Read file headers, MIME, dimensions, pixel count, and metadata.
2. Analyze luminance, dominant/accent palette, saliency, left and right information content in local abbreviated Canvas.
3. Derives `focusX/focusY`, safe area, scrim suggestions and route artwork intensity.
4. Theme Compiler generates complete semantic tokens.
5. Contrast checks for text, muted, focus, status, disabled and overlay.
6. Preview in Home, Conversation, Settings, Dialog fixture.
7. User adjusts focus, safe area, profile and intensity after installation.

### No-AI Guarantee

- Picture pixels do not leave the machine.
- Does not send prompt, palette or metadata to the model service.
- The UI clearly says "generated locally, does not call model".
- Use secure token candidates and ask the user for confirmation when local analysis fails, and do not quietly switch to cloud mode.

### Output

Quick mode retains a sanitized/reencoded copy of the user's original image and generates `preview.webp`, manifest, and
generation metadata. Do not claim that the image was created by Ling AI.

## Mode 2: Generate mode

### User Intent

Users upload reference images or enter visual descriptions, hoping that the image-generating model will generate a theme background without UI.

### Required Inputs

- Visual description, or one or more reference images.
- A configured model with image generation.
- Subject name and `colorScheme`.
- Visual direction: natural, illustrative, abstract, tech, festive or custom description.
- Material/image rights confirmed.

### Model Use

- Standalone Planner is not called.
- Ling uses a versioned Prompt Template to combine user input, local image analysis and Ling safe zone
  Rule combinations create graph requests.
- The model returns pure artwork; tokens, Profile and manifest are still generated by Theme Compiler.

### Pipeline

1. Analyze reference images locally and extract only composition, color palette, brightness and focus suggestions.
2. Generate pattern templates to construct prompt and negative prompt.
3. Display model, target size and estimated number of calls, generated after user confirmation.
4. Perform UI/text/logo/watermark risk checks and image security verification on generated images.
5. Theme Compiler generates token and Presentation Profile suggestions.
6. User preview, can regenerate the image or just recompile the color scheme.

### Prompt Contract

Prompt must contain:

- The output is a separate, continuous, edge-to-edge desktop background, not an app screenshot or UI mockup.
- Reference renderings are only used for color palette, light, atmosphere, subject position and broad composition, not for editing drafts.
- Do not retain windows, sidebars, cards, buttons, input boxes, text, logos, signatures or watermarks.
- The left and right safe zones use Ling's current Home/Sidebar composition and do not hard-code third-party application coordinates.
- Key subjects are away from Sidebar, Title, Main Action, Composer, and Window Edges.
- Midtones are preserved and can withstand light/dark scrim, but the current output only belongs to a separate Theme Pack.
- The character must be clearly of adult age; only original fictional characters can be generated without authorized identity figures.

### Failure Rules

- When there is no available raw model, the mode is disabled and the "go to model workbench" repair action is provided.
- When the model does not support reference images, plain text is allowed to be generated without pretending to use uploaded images.
- Output containing explicit UI/text is marked as verification failed and is not automatically installed.
- If the generation fails, the prompt, reference drawing and selected model will be retained. You can try again from the Generate step.

## Mode 3: Advanced mode

### User Intent

Users expect AI to understand reference images, plan theme structures, generate backgrounds, and give editable theme plans.

### Required Capabilities

- Theme Planner: supports image input and strictly structured output.
- Theme Artwork: Supports raw images; image edit is required when identity maintenance, image expansion or partial repair is required.
- Both characters can choose the same model, or they can choose them separately.

### Additional Controls

- Planner model and drawing model.
- Presentation Profile.
- artwork slot: shell background, home hero, optional corner decoration.
- Style, mood, texture, light, color palette and key visual position.
- safe area, focus point, Home/Conversation artwork intensity.
- Number of variants allowed to be generated, `1..4` for the first stage.
- The original plan JSON, prompt and negative prompt are placed in Advanced Details, collapsed by default.

### Planner Output

Planner can only return strictly structured candidates:

```ts
export interface ThemePlanCandidate {
  readonly title: string;
  readonly summary: string;
  readonly colorScheme: "light" | "dark";
  readonly recommendedProfileId: LingPresentationProfileId;
  readonly palette: readonly ThemePaletteCandidate[];
  readonly artwork: {
    readonly prompt: string;
    readonly negativePrompt: string;
    readonly focusX: number;
    readonly focusY: number;
    readonly safeArea: "left" | "right" | "center" | "none";
    readonly preferredAspectRatio: "16:9" | "16:10" | "21:9";
  };
  readonly rightsFlags: readonly ThemeRightsFlag[];
  readonly warnings: readonly ThemePlanWarning[];
}
```

Forbidden fields: CSS, selector, HTML, JS, font URL, DOM path, component name, ViewId, Logo
replacement and business copy replacement. Unknown fields are discarded by the parser and diagnostics are logged.

### Pipeline

1. Planner analyzes user input and reference images and returns plan candidates.
2. Ling validates JSON, scopes, rights flags and Profile allowlist.
3. Users can view the productization summary before generation and can expand prompt details.
4. Artwork model generates one or more pure background candidates.
5. The user selects candidates and performs an image augmentation/repair if necessary.
6. Theme Compiler reanalyzes and generates the manifest based on the final image, without blindly trusting the Planner palette.
7. All fixtures must be passed before they can be installed.

### Advanced Fallback

- Planner can be downgraded to production mode when it is unavailable, but the user must be prompted and asked for confirmation.
- A draft plan is retained when the Artwork model is unavailable, and "empty topics" are not generated.
- When Planner JSON is invalid, it will automatically retry structured output at most once, and then display a fixable error.
- The regular spliced Theme Pack manifest cannot be output as ordinary text.

## Source Image Classes

When uploading, the user must be allowed to choose or the system may suggest the source type:

| Source | Allowed use | Required warning |
|---|---|---|
| clean wallpaper | can be used directly in quick mode or as a reference for generation | check logo, watermark and authorization |
| UI screenshot/effect mockup | Can only be used as a reference for generation | Cannot be imported directly, a new pure background must be generated |
| personal photo | Can be used for local color enhancement; character generation requires rights confirmation | Not uploaded to the model by default |
| identity reference | Advanced licensing process only | Clarifying adult, likeness, and redistribution rights |
| third-party artwork | Only when the user has the right to use | Successful import does not mean commercial use/distribution |

## Image Output Rules

- Recommended master is `2560x1440`, width at least `2000px`, 16:9.
- When supporting the generator, the highest quality 16:9 will be requested first, and non-16:9 will not be forcibly stretched.
- Compiler can generate previews and controlled crops without adding image details out of thin air.
- Optional variants: `16:10` and `21:9`; use focus/safe area cover when no variant is available.
- Output must not contain UI, logos, branding, signatures, watermarks, readable text, and pseudo-controls.
- Image re-encoding removes unnecessary metadata and retains necessary copyright/attribution files instead of steganographic metadata.

## Progress And Recovery

Unification steps:

```text
Validate -> Analyze -> Plan? -> Generate? -> Compile -> Verify -> Ready
```

- The current step displays running; completed steps display a summary of results.
- Cancel only stops unfinished model requests and does not delete source images and drafts.
- When a user modifies a field that affects upstream, only the relevant downstream results will be invalidated.
- Drafts can be restored locally after the page is closed, but unconfirmed model calls are not automatically restored.
- Cleans up temporary build files after a successful installation; retains a managed copy when the user chooses to save a draft.
- Each failure displays the step name, production reason, retry, and repair path; the original provider responded in Details.

## Cost And Privacy

- Displays the model to be used, the number of images, and the estimated number of calls before any model call.
- Quick mode explicitly marks zero model calls.
- Generate/Advanced mode does not upload local images without user confirmation.
- API Keys are managed by the existing Model Workbench/provider layer, and Theme Studio does not read or display secrets.
- Build logs do not log image bytes, private paths in full prompts, or provider secrets.

## Install Result

The registry source for generating topics is `local-generated`. The manifest contains non-executable build metadata:

```ts
export interface LingThemeGenerationMetadata {
  readonly mode: "quick" | "generate" | "advanced";
  readonly createdAt: string;
  readonly plannerModelRef?: string;
  readonly artworkModelRef?: string;
  readonly promptTemplateVersion?: string;
  readonly sourceAssetCount: number;
}
```

Model references only hold non-secret provider/route display references. Users can choose to remove the topic when exporting it
Generates metadata but does not remove license/attribution warnings.

## Codex Dream Skin Reference Adaptation

References:

- [macOS workflow](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/macos/README.md)
- [Windows workflow](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/windows/SKILL.md)
- [platform comparison](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/docs/platforms.md)
- [reference background prompt guide](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/docs/reference-background-prompt-guide.md)
- [background generation directions](https://github.com/Fei-Away/Codex-Dream-Skin/blob/main/docs/background-generation-prompts.md)

Ling adopted and rewritten this section of the product contract:

- Pure background principle: Do not bake UI, text, buttons, logos and window chrome into images.
- `focusX/focusY`, safe area, task/route artwork mode.
- Local brightness, color palette, salient area, and left-right informativeness analysis.
- Home has rich performance, Conversation/Settings/diagnostics and automatic noise reduction.
- Image size/MIME/path checking, staging, atomic publish, restore and cross-platform validation.
- Reference image responsibilities, negative warning words, cropping safety, character adulthood and material rights confirmation.

Ling does not directly adopt:

- CDP injection, MutationObserver, DOM class coupling, a large number of selectors or `!important`.
- Codex fixed `x=0%-52%`, `x=62%-88%` composition coordinates; Ling based on his own Sidebar, Home,
  Composer and window size establish the fixture and determine the safe zone.
- `appearance:auto` allows a theme to automatically switch to Light/Dark internally; Ling's Light/Dark is an independent Theme Pack.
- Codex brand copy, project labels, status text, character presets and third-party assets.
- Concept renderings with UI are used directly as wallpaper or preview truth.

Dream Skin's software approach is available as an MIT reference, but people, likenesses, third-party images, and effects screenshots require separate rights
review. Ling's Prompt Template should be rewritten and versioned; if software code or long document fragments are copied directly,
Corresponding copyright and license notices must be retained.

## Acceptance

- Quick mode is available even when the network is disconnected, and the pictures do not leave the machine.
- The generation mode can be completed with only one graph generation capability, and it is not mandatory to configure the text model.
- Advanced mode supports the same model or two models taking on the Planner/Artwork role.
- All three modes ultimately go through the same deterministic Theme Compiler.
- Model output cannot be written to CSS, JS, HTML, selector, logo or business copy.
- Each step can be canceled, retried and resumed, and the half-finished theme will not be installed if it fails.
- UI screenshot cannot be installed directly as a background, new pure artwork must be generated.
- Ready can only be marked after `1280x800`, `1440x960`, large screen, and macOS/Windows preview have passed.
