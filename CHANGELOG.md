# Changelog

All notable changes to `@silarhi/app-js` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-12-10

### Changed

- First stable release: from 1.0 on, `@silarhi/app-js` follows [Semantic Versioning](https://semver.org/spec/v2.0.0.html), so a BC break waits for the next major release.

### Removed

- **BC break:** `autoSubmit({ event })`, deprecated in 0.14: use `submitOn: ['…']`.
- **BC break:** the unscoped collection attributes, read with a deprecation warning in 0.x: rename `data-index` to `data-collection-index`, `data-confirm-message` to `data-collection-confirm-message` and `data-item` to `data-collection-item`.
- **BC break:** `passwordToggle()`'s `data-label-show` / `data-label-hide`: rename them to `data-password-toggle-label-show` / `data-password-toggle-label-hide`.

## [0.14.0] - 2026-12-02

### Added

- `submitOnce()`: `lockOn` (default `['submit']`) and `releaseOn` (default `['pageshow']`), the events it listens to on the form or the window.
- `autoSubmit()`: `submitOn`, the events that submit (default `['change']`).

### Changed

- `submitOnce()` no longer listens to `turbo:submit-start` and `turbo:submit-end`: a Turbo app adds them to `lockOn` and `releaseOn`.

### Deprecated

- `autoSubmit({ event })`: use `submitOn`.

## [0.13.0] - 2026-12-02

### Added

- `passkeyLogin()`: sign in with a passkey and no password, from the autofill of the email field or a button; `getOptions` and `verify` reach any server.
- `webauthn()`: `onError`, `beforeSubmit` and `data-webauthn-autostart`.
- `refused` message, `WebauthnFailure`, `WebauthnErrorHandler` and `WebauthnRequestOptionsJson` types.

### Changed

- `webauthn()` reads the options with `PublicKeyCredential.parseCreationOptionsFromJSON()` / `parseRequestOptionsFromJSON()` and writes the answer with `toJSON()` when the browser has them.

### Fixed

- `webauthn()` only shows "already registered" for an `InvalidStateError` during a registration.

## [0.12.1] - 2026-11-27

### Fixed

- `webauthn()` does not ask the browser for a passkey when a form's `data-webauthn-options` are missing, not JSON, or without a `challenge` (or a `user.id` to register), as a form of a custom `selector` can be: it shows the new `invalidOptions` message (default "Passkeys are not available on this page.") and reports the bug through `app.reportError()`, instead of "The passkey failed:" followed by a raw `TypeError`.

## [0.12.0] - 2026-11-26

### Added

- `violationsOf(error)` in `@silarhi/app-js/http` reads the `{"violations": [{path, message}]}` of a refused form, checked: `[]` for any other answer. It pairs with the `FormViolationsResponse` of silarhi/app-js-bundle 0.10.
- `showViolations(form, violations)` in `@silarhi/app-js/form` shows them as Symfony's Bootstrap 5 theme renders them: `is-invalid` on the controls, an `invalid-feedback` message after the field, the errors of the form itself as `alert`s first in it. A path no longer rendered goes with the errors of the form, a field edited again drops its own, and the returned cleanup removes them all. `container` puts the errors of the form elsewhere.
- The `showErrors` and `showFormErrors` parts of a `FieldBehavior`, which `showViolations()` goes through, and `field.showErrors()` / `field.showFormErrors()`. `bootstrapTheme()` implements them and takes `invalidClass`, `feedbackClass` and `alertClass`; a binding or the app defaults can replace them (a widget's own wrapper, toasts).

## [0.11.0] - 2026-11-20

### Fixed

- Showing a `block()` panel no longer makes every field inside required as soon as one of them was rendered required: hidden, none of its fields is required; shown, each is back as Symfony rendered it, its label included, through its own `Field` so a `bindField()` widget and the theme follow. No label got the `required` class before.
- A field with rules of its own inside a panel keeps them (panels are evaluated first), and is never required while its panel is hidden.
- An embedded form as a block (`block(form.get('address'))`) is a panel: hiding it drops its fields' required state.
- A panel writes its fields only when it is hidden, shown, disabled or enabled, so what another definition or the page set on them meanwhile stays.

### Changed

- A panel is a block that is not one field: its element holds controls besides the field's own, or of several names. A control, an empty block and an expanded choice stay one field.
- `.require(block(panel))` is refused at `apply()` with a `FormRuleError`: require the panel's fields.
- With a `form`, the fields of a panel are resolved through it, so a field targeted by path and the same field inside a panel are one `Field`.

### Added

- `.disable()` and `.empty()` on a panel go through each field inside, bindings included. Enabled again, a field rendered disabled stays disabled.

## [0.10.0] - 2026-11-13

### Added

- A select's choices through field behaviors, so a page changes them without reaching into the library that enhances the select (tom-select): `field.options`, `setOptions(options, { silent })`, `addOption(option)`, `removeOption(value, { silent })`, `setOptionDisabled(value, disabled)` and `setPlaceholder(text)`, each a `FieldBehavior` part (`getOptions`, `setOptions`, `addOption`, `removeOption`, `setOptionDisabled`, `setPlaceholder`).
- The type `FieldOption`: `{ value, text, data?, disabled? }`, `data` written as `data-*` attributes.
- The native level writes the `<option>`s: `setOptions()` keeps the empty-value option (the placeholder) and the values still offered selected, and fires `input` / `change` when the selection changed; `setOptions([])` clears; `addOption()` selects nothing; `removeOption()` notifies when the removed choice was selected; a disabled selected choice stays selected. The options parts throw on anything but a `<select>`.

## [0.9.1] - 2026-11-13

### Fixed

- An item of a collection of fields (`notes: FormCollection<FormField>`) is filled with its value: `collections.add(form.get('notes'), 'first')`, and `fillForm()` / `add()` with `{ notes: ['first'] }`, nested collections included. It was added empty.

### Added

- The type `FormItemValues<Item>`, which `CollectionManager.add()` takes: a value for an item that is a field, values keyed like its fields otherwise. `values` is optional.

## [0.9.0] - 2026-11-13

### Added

- **Typed values**: `FormField<E, V>` names the value a field is read as. With `tags: FormField<HTMLElement, string[]>`, `form.field('tags').value` is a `string[]`, and `setValue()` takes `V`, `null` to empty it, or a number for a string field. `V` defaults to `FieldValue`: existing shapes keep compiling.
- **`Field<E, V>`** types `value` and `setValue()`.
- **Typed rule conditions**: `FormDefinition.when()` takes the value type of its source (a path, a `FormView` or a `Field`). `equals()` checks the values, `includes()` only compiles on an array value, `isChecked()` on a boolean. `select(extractor)` switches to what the extractor returns.
- `fillForm()` and `CollectionManager.add()` check each field's value against the shape too.
- `trigger()` checks the `detail` of the custom events declared in `HTMLElementEventMap` (`collection.add`…), and still infers it for any other event.
- The types `FormFieldValue`, `FieldInput` and `TargetValue`, from `@silarhi/app-js/form`. [`silarhi/app-js-bundle`](https://github.com/silarhi/app-js-bundle) 0.5.0 dumps the value of each field.

## [0.8.0] - 2026-11-13

### Added

- **Any element as a form root**: `formView(element)` reads any element holding fields as the node they share, like `.amount-part` around `rent[debits][0][amountPart][amount]` and `…[taxType]`. The name comes from the prefix the fields' names share when no prototype or id tells it, and the id is built from the name as Symfony does, so a wrapper with an id of its own (`rent_debits_0_amountPart_group`) still finds its fields.
- **Typed elements**: `FormField<E>` names the element a field is rendered as. With `country: FormField<HTMLSelectElement>`, `form.get('country').element` is an `HTMLSelectElement | null` and `form.field('country')` a `Field<HTMLSelectElement>`. `FormField` defaults to `HTMLElement`: a form, a collection or an expanded choice stays one.
- **`Field<E>`** is generic, inferred from `new Field(select)` too.
- **Typed values**: on a typed form, `fillForm()`, `CollectionManager.add()` and `each()` check the values against the shape (`add(form.get('phones'), { numbr: '…' })` fails to compile) and type the item views.
- The types `FormElement`, `FormValue`, `FormValues` and `CollectionRef`, from `@silarhi/app-js/form`. [`silarhi/app-js-bundle`](https://github.com/silarhi/app-js-bundle) 0.4.0 dumps the element of each field.

### Changed

- `formView(element)` looks up fields inside the element only, as it already did for a `<form>`: the same form rendered elsewhere on the page (behind a modal) is not seen.
- `FormView.fromElement()` builds a container's id from its name instead of reading the element's id. They are the same for a container Symfony renders.

## [0.7.0] - 2026-11-12

### Added

- **Typed form paths**: `formView<Shape>()` takes the shape of the rendered form and checks every path when compiling. A shape has three kinds of nodes: `FormField` (a control, a radio group, an expanded choice), nested objects (embedded forms) and `FormCollection<Item>` (`phones.2.number`); an optional key marks a field that is not always rendered.
    - `get()` and `field()` take the paths always rendered; `find()` and `has()` take any path. A typo fails with the list of valid paths.
    - Return types follow the path: `form.get('phones').get('2.number')`, and `children` / `childOf()` of a collection return its typed items.
    - A `FormDefinition` built on a typed form checks its sources and targets, `block()` included. A field not always rendered is passed as the node of `form.find()`, once tested.
- **`FormView.find(path)`**: the node at `path`, or `null` when it is not rendered (a field that depends on the form's options or data).
- The types `FormField`, `FormCollection`, `FormPath`, `RequiredFormPath`, `FormNodeAt`, `FormChild` and `AnyShape`, from `@silarhi/app-js/form`. [`silarhi/app-js-bundle`](https://github.com/silarhi/app-js-bundle) generates the shapes from the Symfony form types (`app-js:dump-forms`).

Without a shape, `formView()` takes any string as a path, as before.

## [0.6.0] - 2026-11-10

### Added

- **Form changes** in `@silarhi/app-js/form`, read from the values the server rendered (`defaultValue` / `defaultChecked` / `defaultSelected`), with nothing recorded:
    - `hasFieldChanged(field)`: whether a control differs from its rendered value.
    - `hasChanged(element)`: whether a field of a form, or of any element such as a collection item, changed. A form with a non-empty `data-track-changes` (`refused`, `changed`) counts as changed.
    - `hasUnsavedChanges(scope?)`: whether a `form[data-track-changes]` changed, for a leave-the-page guard.
    - `markFormChanged(element)`: flags the tracked form of `element` as `changed`.

### Changed

- **Collection data attributes** carry their listener's prefix: `data-collection-confirm-message`, `data-collection-item` and `data-collection-index` (the collection's next index). The marker put on added items is `data-collection-item-index`.
- **`passwordToggle()` labels** are `data-password-toggle-label-show` / `data-password-toggle-label-hide`.
- **Removing an item added on the page** no longer asks for confirmation while its fields hold the prototype's values. An item edited, or added with values, still asks, as do the items the server rendered.
- **Removing an item the server rendered** marks its `data-track-changes` form as `changed`.

### Deprecated

- `data-index`, `data-confirm-message`, `data-item`, `data-label-show` and `data-label-hide` are still read when their new name is absent, with a console warning the first time each one is met. They go with the next major version.

## [0.5.1] - 2026-10-30

### Fixed

- **`HttpError.body`** now holds the text of a failed answer that is not JSON, such as the HTML form a 422 renders again, instead of `undefined`. `errorBody()` still reads only a JSON body.
- **`passwordToggle()`** without `aria-controls` looks for its field up the button's ancestors, not only in its parent: a button inside `.input-group-text` finds the input of its group.

## [0.5.0] - 2026-10-30

### Added

- **`@silarhi/app-js/listeners`**: ready-made listeners with no library behind them. Each is a factory whose options default to `data-` attributes, so an app keeps its own markup by passing its selectors.
    - `autoSubmit({ selector?, event? })`: submits the form of a field on `change`, or on the event given (`complete.bs.otpInput` for an OTP input).
    - `submitOnce()`: disables the submit buttons of a form while it submits and sets `aria-busy`. A submission a handler cancelled disables nothing; a Turbo one locks on `turbo:submit-start` and releases on `turbo:submit-end`.
    - `checkAll({ selector?, master?, item?, action? })`: a master checkbox checks every item and shows as indeterminate when only some are; the actions show once an item is checked. Rows added later count.
    - `passwordToggle()`: shows / hides a password field, with its label and icons; hidden again on submit and on unmount.
    - `copyToClipboard({ onSuccess?, onError? })`: copies `data-copy`, or the value or text of `data-copy-target`, on click.
    - `webauthn({ messages? })`: the passkey ceremony of a `form[data-webauthn-options]`, its answer written as JSON in `[data-webauthn-response]`. Messages are in English by default (`WEBAUTHN_MESSAGES`).

## [0.4.0] - 2026-10-30

### Added

- **`@silarhi/app-js/http`**: `fetch()` helpers for a Symfony app (`request`, `getHtml`, `getJson`, `sendJson`, `postForm`), sending `X-Requested-With` and rejecting with an `HttpError` outside 2xx, its JSON body included. `statusOf()` and `errorBody()` read the failure.
- **`@silarhi/app-js/testing`**: `mountFixture()` / `resetFixtures()` to mount a real `App` on some markup, `connectListener()`, `connectListenerWithoutCleanup()` and `connectListenerAsync()` to connect one listener to one element.
- **`persistent` app option**: with `persistent: '[data-turbo-permanent]'`, `unmount()` keeps what a persistent element holds connected, so a Turbo render does not tear it down and connect it again. An unmount of the persistent element itself, or of a part of it, still tears it down.
- **`byId(id, type, scope?)`**: checks the element's type, `null` on a mismatch. `ElementType` is exported.
- **`setHiddenClass()` / `getHiddenClass()`**: the app-wide class of `show()`, `hide()`, `toggle()` and of the form fields (`HIDDEN_CLASS` is the default, `hidden`).
- Collection events are typed on elements and `document` once `@silarhi/app-js/form` is imported (`CollectionEventMap`).

### Migration

- `bootstrapTheme()` no longer defaults `hiddenClass` to `hidden`: without one, it uses the app-wide class, `hidden` unless `setHiddenClass()` changed it.

## [0.3.1] - 2026-10-29

### Changed

- No code change: first release published by the hardened workflow (build and publish in separate jobs, actions pinned by SHA, tags must be on `main`).

## [0.3.0] - 2026-10-23

### Changed

- **BC break:** `CollectionManager` is a plain service: its `app` option is required, and it no longer owns a listener nor takes the app from the first button that connected (an `add()` before that appended items nobody mounted). Its selectors are the markup's: `collection`, `item`, `wrapper`.
- **BC break:** the add/remove buttons have their own listener, **`collectionListener(serviceId, buttonSelectors?)`**. It reads the manager from the app on the first click, so the service is only built where a collection is used. The id is typed against `ServiceMap`: only the id of a `CollectionManager` service compiles.

### Added

- `CollectionManager.addFrom(button, values?)`: adds to the collection of a button's wrapper.
- `DEFAULT_BUTTON_SELECTORS`, `CollectionButtonSelectors`, `CollectionManagerId`.

### Migration

```ts
// before
const collections = new CollectionManager({ confirm, selectors: { collection: '.rows', add: '.add-row' } })
new App({ listeners: [collections.listener], services: { collections: () => collections } })

// after
new App({
    services: {
        collections: (container): CollectionManager =>
            new CollectionManager({ app: container.get('app'), confirm, selectors: { collection: '.rows' } }),
    },
    listeners: [collectionListener('collections', { add: '.add-row' })],
})
```

## [0.2.1] - 2026-10-23

### Fixed

- **`registerPage()`** replays the `loadPage()` calls waiting for a page in a microtask, once the registering script has run. A page entry registers itself while its module is still evaluating: run synchronously from that call, an initializer reading a binding its module declares further down threw a TDZ `ReferenceError` (#5).

## [0.2.0] - 2026-10-22

### Added

- **`Container`**: lazy services and plain parameters, Symfony-style. Typed ids through `ServiceMap` (or `defineServices()` + `ServicesOf<>`), classes as their own id, "Did you mean" hints, circular reference detection. Wired into `App`: `services` / `parameters` options, `app.get()`, `app.getParameter()`.
- **DOM / CSS helpers**: `byId`, `findOne`, `findAll`, `trigger`, `escapeHtml`, `appendHTML`, `domReady`, `show` / `hide` / `toggle`.
- **`lazyListener()`**: a listener shipped in its own chunk, imported on the first matching element.
- **`@silarhi/app-js/form`** (separate entry):
    - `formView()`: reads a rendered Symfony form from the DOM by path (`get`, `has`, `children`, `childOf`, `field`).
    - `Field`: value, required, disabled, visibility and events, each a `FieldBehavior` part resolved field → element (`bindField`) → app (`setFieldDefaults`) → native (`bootstrapTheme`), with `next()`. `setValue()` notifies `input` / `change` unless `silent`.
    - `FormDefinition`: declarative dependent-field rules that cascade, never require hidden fields, and throw a `FormRuleError` naming the rule.
    - `CollectionManager`: prototype items with lifecycle events, a confirm adapter, prefilled `add(collection, values)` via `fillForm`.
    - `FieldNotFoundError`, `radioGroup`, `getElementValue` / `setElementValue`.

## [0.1.0] - 2026-10-21

### Added

- `App` orchestrator for server-rendered apps, with no runtime dependency and no DOM driver: call `mount()` /
  `unmount()` from `@silarhi/turbo`'s `TurboHandler`, a fragment swap, or a page load.
- Boot-once modules (`start()`), per-element listeners (`{ selector, connect }` returning an optional cleanup) and
  lazy page initializers (`data-page` / `data-page-params`, one chunk per page id), all registered by the consumer
  through the constructor or `addModule()` / `addListener()` / `addPages()` / `registerPage()`.
- Idempotent mounts, an `unmount()` that also sweeps elements already removed from the document, and `data-page`
  initializers that always connect after the consumer's listeners.
- `defineListener()` / `defineModule()` / `definePage()` typing helpers, `findAllSelf()` and `on()` DOM helpers.

[1.0.0]: https://github.com/silarhi/app-js/compare/v0.14.0...v1.0.0
[0.14.0]: https://github.com/silarhi/app-js/compare/v0.13.0...v0.14.0
[0.13.0]: https://github.com/silarhi/app-js/compare/v0.12.1...v0.13.0
[0.12.1]: https://github.com/silarhi/app-js/compare/v0.12.0...v0.12.1
[0.12.0]: https://github.com/silarhi/app-js/compare/v0.11.0...v0.12.0
[0.11.0]: https://github.com/silarhi/app-js/compare/v0.10.0...v0.11.0
[0.10.0]: https://github.com/silarhi/app-js/compare/v0.9.1...v0.10.0
[0.9.1]: https://github.com/silarhi/app-js/compare/v0.9.0...v0.9.1
[0.9.0]: https://github.com/silarhi/app-js/compare/v0.8.0...v0.9.0
[0.8.0]: https://github.com/silarhi/app-js/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/silarhi/app-js/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/silarhi/app-js/compare/v0.5.1...v0.6.0
[0.5.1]: https://github.com/silarhi/app-js/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/silarhi/app-js/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/silarhi/app-js/compare/v0.3.1...v0.4.0
[0.3.1]: https://github.com/silarhi/app-js/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/silarhi/app-js/compare/v0.2.1...v0.3.0
[0.2.1]: https://github.com/silarhi/app-js/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/silarhi/app-js/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/silarhi/app-js/releases/tag/v0.1.0
