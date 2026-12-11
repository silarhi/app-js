# @silarhi/app-js

Tiny, framework-agnostic orchestrator for server-rendered apps. No runtime dependency: no jQuery, no Bootstrap, no
Turbo required.

- **Modules** — boot-once hooks (`document` / `window` / library globals), run by `app.start()`
- **Listeners** — `{ selector, connect(element, { app }) }`, connected once per element on every `app.mount(container)`;
  the optional returned cleanup runs on `app.unmount(container)`
- **Pages** — lazy initializers declared in markup (`data-page`), each shipped in its own chunk
- **Services** — a lazy container with typed ids and Symfony's services / parameters split
- **Forms** (`@silarhi/app-js/form`) — Symfony form collections, dependent-field rules, value helpers, server
  violations
- **HTTP** (`@silarhi/app-js/http`) — `fetch()` helpers that speak Symfony's AJAX conventions
- **Ready-made listeners** (`@silarhi/app-js/listeners`) — autosubmit, submit-once, check-all, password toggle,
  copy to clipboard, passkeys
- **Testing** (`@silarhi/app-js/testing`) — fixtures and listener harnesses for an app's own tests

```bash
pnpm add @silarhi/app-js
```

## Usage

```js
import { App } from '@silarhi/app-js'
import confirm from './modules/confirm'
import tooltip from './listeners/tooltip'
import datepicker from './listeners/datepicker'

const app = new App({
    modules: [confirm],
    listeners: [tooltip, datepicker],
    pages: {
        'user-form': () => import('./pages/user-form'),
    },
})

app.start()
app.mount(document)
```

The core ships no listener or module of its own, only the built-in `data-page` one.
More can be registered at any time with `app.addModule()`, `app.addListener()`, `app.addPages()` or
`app.registerPage()`, so a shared package can export its own listeners for apps to spread in.

### Modules

```js
// modules/confirm.js
import { defineModule, on } from '@silarhi/app-js'

export default defineModule(() => {
    on(document, 'click', (event) => {
        const trigger = event.target.closest('[data-confirm]')
        if (trigger && !window.confirm(trigger.dataset.confirm)) {
            event.preventDefault()
        }
    })
})
```

A module runs once, on `app.start()`, in registration order; one added later with `app.addModule()` runs right away.
It binds to `document`, `window` or library globals only, never to elements a partial render may replace: those belong
in a listener. Its return value is ignored, as a module lives as long as the page. It may be async: `start()` does not
wait for it, and a rejection is reported like a synchronous throw.

### Listeners

```js
import { defineListener, on } from '@silarhi/app-js'

export default defineListener({
    selector: '[data-autosubmit]',
    connect: (select) => on(select, 'change', () => select.form?.requestSubmit()),
})
```

Listeners connect in registration order. `mount()` skips elements already connected, so overlapping mounts are safe;
`unmount()` disconnects the container, its descendants and any element that already left the document.

`connect` may be async. A cleanup that resolves after the element was disconnected runs right away, and a rejection is
reported like a synchronous throw. `app.whenConnected(root)` settles once the async connects started within `root` have
settled (`undefined` when none is pending), e.g. `app.mount(frame); await app.whenConnected(frame)`.

#### Lazy listeners

Keep the heavy imports at the top of the listener file and default-export `defineLazyListener({ connect })`, with no
selector: `lazyListener()` holds it in the entry, and the chunk is imported on the first matching element only.

```js
// listeners/datepicker.js
import flatpickr from 'flatpickr'
import { defineLazyListener } from '@silarhi/app-js'

export default defineLazyListener({
    connect(input) {
        const picker = flatpickr(input)
        return () => picker.destroy()
    },
})
```

```js
// app.js
import { App, lazyListener } from '@silarhi/app-js'

const app = new App({
    listeners: [lazyListener('[data-datepicker]', () => import('./listeners/datepicker'))],
})
```

The chunk is imported once (concurrent connects share it, a failed import is retried on the next connect). A full
`defineListener()` export works too, so one file can be registered eagerly or lazily; its own selector is then ignored.

### Pages

```html
<div data-page='["user-form"]' data-page-params='{"userId": 42}'></div>
<div data-page="dashboard"></div>
```

```js
// pages/user-form.js
import { definePage } from '@silarhi/app-js'

export default definePage(({ app, container, userId }) => {
    // …
    return () => {
        /* cleanup */
    }
})
```

The `data-page` listener always connects after the consumer's listeners and waits for their async connects within its
element (lazy listeners included), so page code can rely on them. Listeners outside the element are not waited for. A
chunk is imported once (concurrent loads share it, a failed import is retried); `app` and `container` always win over
params of the same name.

A page registered by its own entry script (`app.registerPage('dashboard', page)`, without a `pages` loader) may load
after the app has mounted: its markers wait, then run once that script has finished evaluating, so the page can read
bindings its module declares after the `registerPage()` call.

### Services and parameters

```js
const app = new App({
    parameters: window.appConfig, // { locale, routes, sentryDsn… }
    services: {
        translator: async () => new (await import('./Translator')).default(),
        modalManager: (container) => new ModalManager(container.get('translator')),
    },
})

app.get('modalManager') // built on first use, then shared
app.getParameter('locale')
```

Factories receive the container and run on the first `get()`. An async factory is shared while pending and retried
after a rejection. Mistyped ids get a Symfony-style hint (`Did you mean this: "modalManager"?`), cycles report their
path, and replacing a service that was already built throws. Parameters are plain values, functions included: they are
never called. `app` is always registered.

Type the ids with declaration merging, the way a compiled Symfony container does:

```ts
declare module '@silarhi/app-js' {
    interface ServiceMap {
        modalManager: ModalManager
        translator: Promise<Translator>
    }
    interface ParameterMap {
        locale: string
    }
}
```

Or derive the map from the registrations, so there is no second list to keep in sync. Factories that read the
container need an explicit return type, otherwise inference loops through `ServiceMap`:

```ts
export const services = defineServices({
    translator: async () => new Translator(),
    modalManager: async (c): Promise<ModalManager> => new ModalManager(await c.get('translator')),
})

declare module '@silarhi/app-js' {
    interface ServiceMap extends ServicesOf<typeof services> {}
}
```

A class can also be its own id, typed with no declaration: `app.container.set(ToastManager, () => new ToastManager())`,
then `app.get(ToastManager)`.

### Errors

Every error the app catches — a module failing to start, a listener failing to connect or disconnect, a page failing
to load — goes to `onError`, `console.error` by default:

```js
const app = new App({
    onError: (error, context) => Sentry.captureException(error, { extra: context }),
})
```

`context.type` is `'module'`, `'connect'`, `'disconnect'` or `'page'`, with the module, listener and element, or page id
that failed. Listeners and pages can call `app.reportError(error, context)` to report their own failures the same way.

### Utilities

`domReady`, `byId(id, scope?)`, `findOne`, `findAll` (an array), `findAllSelf`, `on` (returns its removal), `trigger` (bubbling, cancelable
`CustomEvent`, returned), `escapeHtml`, `appendHTML` (returns the appended elements) and `show` / `hide` / `toggle`
(a `hidden` class by default; pass `'d-none'` for plain Bootstrap).

`byId(id, HTMLInputElement, scope?)` checks the type instead of asserting it: an element of another type is `null`,
like a missing one. `setHiddenClass('d-none')`, once at boot, makes `show` / `hide` / `toggle` and the form fields use
that class when none is passed; it returns the restoration of the previous one.

### Forms

```js
import { CollectionManager, collectionListener, Field, FormDefinition, formView } from '@silarhi/app-js/form'
```

**Form views.** `formView()` reads a rendered Symfony form straight from the DOM, by path:

```twig
<div {{ load_page('party', {form: form.vars.id}) }}>{{ form(form) }}</div>
```

```js
export default function party({ form: id }) {
    const form = formView(id) // or formView(formElement), formView(anyContainer)

    form.get('address.city') // a FormView node: id, fullName, name, path, parent, element, children
    form.get('phones.2.number') // collection items by index
    form.has('siren') // false when the field is not rendered
    form.get('adress') // throws a FieldNotFoundError: No field "adress" in "user". Did you mean this: "address"?
    form.get('phones').children // the rendered items, in document order
    form.get('phones').childOf(row) // the item a row belongs to, from the names inside it

    form.field('tags').value // ['a', 'c']: the node's Field
    form.field('address.city').setValue('Toulouse')
}
```

Symfony builds every id and name from the path (`user_address_city`, `user[address][city]`), so nothing is parsed
back from ids, where `_` in field names would be ambiguous, and nothing is cached: items added later are found
right away. A node only navigates; `field(path)` returns its `Field`, one per node, following the DOM too.

Any element holding fields is a root: the node its fields share. `formView(dom('.amount-part'))` around
`rent[debits][0][amountPart][amount]` and `…[taxType]` is the `amountPart` node, with `field('amount')`, whatever id
the wrapper carries. An element (a `<form>` too) also scopes the lookups: the same form rendered elsewhere on the page,
behind a modal, is not seen.

**Typed paths.** Given the shape of the form, paths are checked when compiling:

```ts
import { type FormCollection, type FormField, formView } from '@silarhi/app-js/form'

interface PartyForm {
    name: FormField // a control, a radio group, an expanded choice
    country: FormField<HTMLSelectElement> // the element it is rendered as, HTMLElement by default
    tags: FormField<HTMLElement, string[]> // and the value it is read as, any FieldValue by default
    address: { city: FormField } // an embedded form
    phones: FormCollection<{ number: FormField }> // a collection: `phones.2.number`
    siren?: FormField // not always rendered (it depends on the form's options or data)
}

const form = formView<PartyForm>(id)
form.get('address.city')
form.get('phones').get('2.number') // return types follow the path
form.find('siren')?.field().setValue('') // FormView | null
form.get('adress.city') // TS2345: '"adress.city"' is not assignable to '"address" | "address.city" | …'
form.get('siren') // error: not always rendered, so it goes through find()
form.get('country').element?.selectedOptions // HTMLSelectElement | null, and field('country') is a Field<HTMLSelectElement>
collections.add(form.get('phones'), { numbr: '0102' }) // error: values are keyed like the item's fields
form.field('tags').value // string[]; setValue(true) fails to compile
definition.when('tags').includes('a') // conditions take the source's values: includes() only on an array, isChecked() on a boolean
```

`get()` and `field()` take the paths that are always rendered, `find()` and `has()` any path. A typed form makes a
`FormDefinition` check its targets too, and `fillForm()`, `collections.add()` and `collections.each()` the values and
item views of its collections. Without a shape, `formView()` takes any string, as before. The shape is a type
only: the DOM stays the source, and a wrong shape still fails at runtime with a `FieldNotFoundError`.

**Fields.** `Field` is what a page does with a field, with or without a form view:

```js
const city = new Field(document.getElementById('user_address_city')) // a control, a radio (its group),
const tags = new Field(document.getElementById('user_tags')) //          or a container (an expanded choice)

tags.value // ['a', 'c']: a checkbox is a boolean, a radio group its value, an expanded choice an array
tags.setValue(['b']) // fires `input` then `change`, bubbling, on what it changed; { silent: true } skips them
city.setRequired(true) // the control (every radio of a group; aria-required on a checkbox group) and its label
city.setDisabled(true)
city.required // true; city.disabled too: read back through the behavior levels like the rest
city.hide() // its group; city.setVisible(false, 'self') hides the element itself
city.empty() // setValue(null): unchecked, cleared, or no option selected
city.onChange(handler) // returns the removal

const lease = new Field(document.getElementById('rent_lease')) // a select
lease.setOptions([{ value: '12', text: 'Lease 12', data: { tenant: 'Ada' } }]) // its empty option stays; data-* attributes
lease.addOption({ value: '13', text: 'Lease 13' }) // once per value, selects nothing: lease.setValue('13') does
lease.setPlaceholder('Pick a lease') // a select's empty option, an input's placeholder attribute
lease.options // [{ value: '12', text: 'Lease 12', data: { tenant: 'Ada' } }, …]: the empty option left out
lease.removeOption('12') // input + change when it was selected ({ silent: true } skips them)
lease.setOptionDisabled('13', true) // { …, disabled: true } in options; a selected choice stays selected
lease.setOptions([]) // clears the choices: there is no clearOptions()
```

A `FieldOption` is `{ value, text, data?, disabled? }`, as `options` reads it back. `setOptions()` keeps the values
still offered selected and fires `input` / `change` when the selection changed (`{ silent: true }` skips them). A library that renders its own list (tom-select) wraps them in its `bindField()`
behavior, the native level having written the `<option>`s.

**Behaviors.** Each operation of a field is a part of a `FieldBehavior`: `getValue`, `setValue`, `isRequired`,
`setRequired`, `isDisabled`, `setDisabled`, `getOptions`, `setOptions`, `addOption`, `removeOption`,
`setOptionDisabled`, `setPlaceholder` and `on` for the control; `group`, `label`, `setVisible`, `markRequired`,
`showErrors` and `showFormErrors` for the markup. A field resolves each part on every call through four levels, the
first that implements it winning:

| Level   | Set with                             | For                                                          |
| ------- | ------------------------------------ | ------------------------------------------------------------ |
| Field   | `new Field(el, { behavior })`        | one field                                                    |
| Element | `bindField(el, behavior)`            | a library that took the element over (tom-select, a picker…) |
| App     | `setFieldDefaults(...behaviors)`     | the whole app, at boot: markup conventions, app-wide rules   |
| Native  | built in                             | the browser's controls and Symfony's Bootstrap markup        |

Every part takes one object: the field, its own parameters, and `next()` to let the level below answer, before or
after its own work. Destructure only what you use:

```js
import { bindField, bootstrapTheme, setFieldDefaults } from '@silarhi/app-js/form'

// App: the markup convention, and a rule for date inputs only; the rest goes to next()
setFieldDefaults(bootstrapTheme({ groupSelector: '.mb-3', hiddenClass: 'd-none' }), {
    getValue: ({ field, next }) => (field.element?.matches('[data-date]') ? toIso(field.element.value) : next()),
})

// Element: from the listener that enhances it
export default defineListener({
    selector: 'select[data-autocomplete]',
    connect(select) {
        const ts = new TomSelect(select)
        const unbind = bindField(select, {
            getValue: () => ts.getValue(),
            setValue: ({ value, silent }) => ts.setValue(value ?? '', silent), // null empties; notify unless silent
            setDisabled: ({ disabled }) => (disabled ? ts.disable() : ts.enable()),
            setOptions: ({ next }) => {
                next() // the <option>s
                ts.clearOptions()
                ts.sync()
            },
        })

        return () => {
            unbind()
            ts.destroy()
        }
    },
})

// Field: one instance, wrapping the level below
new Field(el, {
    behavior: {
        markRequired: ({ label, required, next }) => {
            next() // the `required` class
            label.toggleAttribute('data-required', required)
        },
    },
})

formView(id, { field: { behavior } }) // every field of the form; same `field` option on FormDefinition
```

A part left out falls to the level below, so a tom-select binding that only takes over `setRequired` still gets its
label marked by `markRequired`. Bind the control, or an expanded choice's container. The app defaults are read on
every call: `setFieldDefaults()` replaces them and returns their restoration. `bootstrapTheme({ groupSelector,
hiddenClass, requiredClass, invalidClass, feedbackClass, alertClass })` returns the markup parts; the native level uses
its defaults (`.form-group`, a `hidden` class, a `required` label class, Bootstrap 5's error classes), and its `label`
looks in `field.group`, so a `group` from any level moves it too.

**Collections.** `CollectionManager` adds items from `data-prototype` and removes them, mounting new items and
unmounting removed ones. It is a service like any other, given its app; `collectionListener(id)` hands it the add and
remove buttons, reading the service from the app on the first click, so the manager is only built where a collection
is used:

```ts
const app = new App({
    services: {
        collections: (container): CollectionManager =>
            new CollectionManager({
                app: container.get('app'),
                confirm: (message) => container.get('modalManager').confirm(message), // default: window.confirm
                selectors: { collection: '.form-collection' }, // item, wrapper
            }),
    },
    listeners: [collectionListener('collections')], // or ('collections', { add: '.add-row', remove: '.remove-row' })
})
```

The id is typed against `ServiceMap`: `collectionListener()` only takes the id of a `CollectionManager` service. The
markup selectors are the manager's (`DEFAULT_SELECTORS`), the button selectors the listener's
(`DEFAULT_BUTTON_SELECTORS`). An add button adds to the collection of its wrapper, as `collections.addFrom(button)`
does; a remove button's click does not bubble.

The lifecycle goes through bubbling events on the collection element, with `{ collection, item, index }` as detail.
Listen on `document` for every collection, or on one collection element:

| Event                | When                                                  |
| -------------------- | ----------------------------------------------------- |
| `collection.add`     | new item in the DOM, before it is mounted             |
| `collection.added`   | after it is mounted                                   |
| `collection.remove`  | before confirmation; `preventDefault()` keeps the item |
| `collection.removed` | item unmounted and removed                            |

Importing `@silarhi/app-js/form` types them in `HTMLElementEventMap` and `DocumentEventMap`, so
`on(document, 'collection.added', (event) => event.detail.item)` needs no cast.

Only remove buttons with a `data-collection-confirm-message` ask for confirmation, and an item added on the page only
once one of its fields changed (see `hasChanged()` below): adding an item then removing it right away asks nothing. An
item added with `values` differs from its prototype, so it asks. Removing an item the server rendered marks its
`data-track-changes` form as `changed`. A remove button can remove another ancestor than its item with
`data-collection-item=".selector"`.

Since 1.0, the former unscoped names (`data-index`, `data-confirm-message`, `data-item`, and `passwordToggle()`'s
`data-label-show` / `data-label-hide`) are no longer read: rename them to their `data-collection-*` and
`data-password-toggle-label-*` forms.

From a page, `collections.each(form.get('items'), ({ item, index, form }) => form.field('label').onChange(…))`
runs for existing items and for every added one, with each item as a `FormView`, and returns its unsubscription.
A collection can be given as its `FormView`, its element or its id. `add(collection, values)` adds an item already
filled, keyed like its fields: nested objects fill embedded forms, arrays add nested collection items, `{ id }` selects
an entity. An item that is a field takes its value: `add(form.get('notes'), 'first')`, `{ notes: ['first'] }`. The filling itself is `fillForm(node, values, addItem)`, exported for custom item flows:

```js
collections.add(form.get('phones'), { number: '0102', type: { id: 3 }, tags: ['work'] })
```

The next index comes from `data-collection-index` when the template renders it (Symfony's documented
`data-index`, scoped: `data-collection-index="{{ form|length > 0 ? form|last.vars.name + 1 : 0 }}"`), else from the
highest index in the items' ids. It is then kept in `data-collection-index`, so an index is never reused after a
removal.

**Dependent fields.** `FormDefinition` shows, hides, requires, disables or empties fields depending on others:

```js
export default function party({ form: id }) {
    const definition = new FormDefinition({ form: formView(id) })
    definition.when('hasVAT').isChecked().showAndRequire('VATStartDate')
    definition.when('type').equals('company').show('siren', 'vatNumber')

    return definition.apply() // the page cleanup
}
```

With `form`, string targets are paths (checked, for a typed form: a field not always rendered is passed as
`form.find()`'s node, once tested); without, element ids. Targets can also be elements, `Field`s, `FormView`s, or
`block(target)` to toggle the element itself instead of its `.form-group`. A mistyped path fails at `apply()` with
the rule it belongs to: `Cannot resolve the "show" target of rule #2: No field "sirne" in "party"…`.

Rules follow values set by code too, since `setValue()` notifies, and they cascade: a field a rule empties feeds the
rules that read it. A hidden target is never required (the browser would block the submit on a field nobody can see);
shown again, it is required as its `.require()` rules say, else as Symfony rendered it. A `block()` that is not one field
(a panel: several fields, or an embedded form as `block(form.get('address'))`) makes none of them required while hidden, and each is back as Symfony rendered it once shown; a field inside
with rules of its own keeps them. Require the fields of a panel, not the panel: `apply()` refuses it. Disabling or
emptying a panel goes through each field inside, so a `bindField()` widget (tom-select…) and the theme follow; enabled
again, a field rendered disabled stays so, and a field's own `.disable()` rules have the last word. A panel writes its
fields only when it is hidden, shown, disabled or enabled, so what another definition or the page set on them meanwhile
stays; with a `form`, its fields are the form's own, the `Field`s its paths give.

**Values.** `getElementValue` / `setElementValue` read and write a single control (checkbox → boolean, radio → its
group's value, multiple select → array). They only touch the native control: a widget that took it over is driven
through its `bindField()` behavior. `radioGroup(radio)` returns the radios
sharing its name within its form, as the browser groups them.

**Changes.** `hasFieldChanged(field)` compares a control with the value the server rendered, which the browser keeps as
`defaultValue` / `defaultChecked` / `defaultSelected`: nothing is recorded, the DOM holds the answer. `hasChanged(element)`
reads a form's controls or the ones inside any element (a collection item). `hasUnsavedChanges()` reads the forms opted
in with `data-track-changes`, for a leave-the-page guard:

```twig
{%- set attr = attr|merge({'data-track-changes': form.vars.submitted ? 'refused' : ''}) -%}
```

A non-empty `data-track-changes` is a change the fields cannot show: `refused` (a submitted form rendered back) or
`changed`, set by `markFormChanged(element)` (an item removed). A widget rewriting a field when it starts declares the
new starting value with `field.defaultValue = field.value`.

**Errors.** A missing path or id throws a `FieldNotFoundError` (a `ReferenceError`) with its `path` and the closest
existing names in `suggestions`, so an optional field can be told apart from a typo. A rule that cannot resolve its
source or target throws a `FormRuleError` from `apply()`, with the 1-based `rule`, its `role` (`source`, `show`,
`require`…) and the underlying error as `cause`.

**Violations.** `showViolations(form, violations)` shows the errors a submission was refused with, through the
`showErrors` part of each field and the `showFormErrors` part of the form. By default they are rendered as Symfony's
Bootstrap 5 theme renders them: `is-invalid` on the controls of each field and an `invalid-feedback` message after it
(after its `.input-group`, or the `.form-check` of a checkbox; inside the container of an expanded choice), the errors
of the form itself (`path: ''`) as `alert`s first in its element. It returns their removal:

```js
import { on } from '@silarhi/app-js'
import { formView, showViolations } from '@silarhi/app-js/form'
import { postForm, violationsOf } from '@silarhi/app-js/http'

let clear = () => {}
on(element, 'submit', async (event) => {
    event.preventDefault()
    clear()
    try {
        await postForm(element.action, element)
    } catch (error) {
        clear = showViolations(formView(element), violationsOf(error))
    }
})
```

A path is a `formView()` one (`phones.0.number`), as silarhi/app-js-bundle's `FormViolationsResponse` answers it. A
path no longer rendered, or an embedded form rendered without its wrapper, goes with the errors of the form; a field
edited again drops its own; a control the server rendered invalid stays so. The messages are text, never markup.
`container` puts the errors of the form elsewhere. Another theme configures the classes, or replaces the parts, at any
level:

```js
// The app: other classes, and the errors of the form as toasts
setFieldDefaults(bootstrapTheme({ invalidClass: 'error', feedbackClass: 'help is-danger' }), {
    showFormErrors: ({ messages }) => {
        const toasts = messages.map((message) => toast(message))
        return () => toasts.forEach((toast) => toast.dismiss())
    },
})

// A library that hides the control: the errors go under its own wrapper
bindField(select, { showErrors: ({ messages }) => showUnder(ts.wrapper, messages) })
```

`showErrors` returns the removal, or `null` when the field has nowhere to show them, which sends them to the form's.
`field.showErrors(messages)` runs it on its own, without the clearing on edit.

### With Hotwire Turbo

Drive `mount` / `unmount` from [`@silarhi/turbo`](https://www.npmjs.com/package/@silarhi/turbo):

```js
import { TurboHandler } from '@silarhi/turbo'

app.start()
new TurboHandler({
    onMount: (container) => app.mount(container),
    onUnmount: (container) => app.unmount(container),
}).start()
```

Turbo moves `data-turbo-permanent` elements to the next page instead of rendering them again. Tell the app, so a page
unmount leaves what they hold connected instead of tearing it down and connecting it again:

```js
const app = new App({ persistent: '[data-turbo-permanent]', listeners: [/* … */] })
```

An unmount of the persistent element itself, or of a frame inside it, still disconnects what it covers, and a
persistent element the next page dropped is disconnected by the next unmount.

The ready-made listeners know no Turbo: `submitOnce()` is told of the submissions Turbo sends itself with
`submitOnce({ lockOn: ['submit', 'turbo:submit-start'], releaseOn: ['pageshow', 'turbo:submit-end'] })`.

### HTTP

```js
import { errorBody, getHtml, getJson, postForm, sendJson, statusOf, violationsOf } from '@silarhi/app-js/http'

const html = await getHtml(link.href) // then appendHTML() and app.mount() it
const events = await getJson('/api/events', { params: { city: 'toulouse', page: 2 } })
await sendJson('PUT', `/api/events/${id}/like`, { like: true })
await postForm(form.action, form) // multipart, as the browser sends it, files included
```

Every request carries `X-Requested-With: XMLHttpRequest`, so `Request::isXmlHttpRequest()` can answer a fragment.
An answer outside 2xx rejects with an `HttpError` holding its `status` and its `body`: parsed when it is JSON, else its
text (the form a 422 renders again, to put back in the page). `errorBody()` reads a JSON one, as the server describes
it (unchecked), and `violationsOf()` the `{"violations": [{path, message}]}` of a refused form, checked (`[]` for any
other answer), for `showViolations()`:

```js
try {
    await postForm('/register', form)
} catch (error) {
    if (statusOf(error) === 422) {
        clear = showViolations(formView(form), violationsOf(error))
    } else if (statusOf(error) === 0) {
        // no answer at all: offline, blocked
    }
}
```

`sendJson()` and `postForm()` resolve to the JSON answer, `null` when there is none (204) or it is not JSON. Each
helper takes `fetch()` options last (headers, `signal`…), and `request(url, init)` is the base they share.

### Ready-made listeners

`@silarhi/app-js/listeners` holds listeners with no library behind them. Each is a factory whose options default to
`data-` attributes, so an app bundles only the ones it registers and can keep its own markup:

```js
import {
    autoSubmit,
    checkAll,
    copyToClipboard,
    passkeyLogin,
    passwordToggle,
    submitOnce,
    webauthn,
} from '@silarhi/app-js/listeners'

new App({
    listeners: [
        autoSubmit(), // [data-autosubmit]
        autoSubmit({ selector: '[data-otp-autosubmit]', submitOn: ['complete.bs.otpInput'] }),
        submitOnce(), // form[data-submit-once]
        checkAll({ selector: '.check-all-container', master: '.check-all', item: '.check-item' }),
        passwordToggle(), // [data-password-toggle]
        copyToClipboard({ onSuccess: (button, text, { app }) => app.get('toasts').success('Copied') }),
        webauthn({ messages: { notAllowed: 'La clé d’accès n’a pas été utilisée : réessayez.' } }),
        passkeyLogin(), // [data-passkey-login]
    ],
})
```

| Listener | Markup | Does |
|---|---|---|
| `autoSubmit()` | `[data-autosubmit]` on a field (or a form) | `requestSubmit()` its form on the events of `submitOn` (default `['change']`) |
| `submitOnce()` | `form[data-submit-once]` | disables its submit buttons while it submits, sets `aria-busy` |
| `checkAll()` | `[data-check-all]` holding `[data-check-all-master]`, `[data-check-all-item]`, `[data-check-all-action]` | a master checks every item (indeterminate when some are); the actions show once one is checked |
| `passwordToggle()` | `[data-password-toggle][aria-controls]`, `data-password-toggle-label-show` / `data-password-toggle-label-hide`, `[data-password-toggle-icon="show"/"hide"]` | shows / hides the password, hidden again on submit and on unmount |
| `copyToClipboard()` | `[data-copy="text"]` or `[data-copy-target="#selector"]` | copies on click, then `onSuccess` / `onError` |
| `webauthn()` | `form[data-webauthn-options]` (JSON), `data-webauthn-action="register"`, `data-webauthn-autostart`, `[data-webauthn-response]`, `[data-webauthn-error]` | runs the passkey ceremony on submit (or at once with `autostart`), then submits its answer |
| `passkeyLogin()` | `[data-passkey-login]` with `data-passkey-login-options` and `data-passkey-login-result` URLs, `[data-passkey-login-button][hidden]`, `[data-webauthn-error]` | signs in with a passkey, no password: from the autofill of the `autocomplete="username webauthn"` field, or the button |

Since 1.0, `autoSubmit()` no longer takes the former `event` option: pass `submitOn`, a list like the events of
`submitOnce()`.

`submitOnce()` locks on the events of `lockOn` (default `['submit']`) and releases on those of `releaseOn` (default
`['pageshow']`, the page restored from the back/forward cache), on the form or the window. It waits for every handler of
a cancelable one: a submission one cancelled (validation, a confirm dialog) disables nothing. A library that cancels
`submit` to send the form itself adds its own events to the defaults:
`submitOnce({ lockOn: ['submit', 'turbo:submit-start'], releaseOn: ['pageshow', 'turbo:submit-end'] })` with Turbo. `checkAll()` and
`passwordToggle()` hide with the app-wide class (`setHiddenClass('d-none')` for Bootstrap).

`webauthn()` shows its failures in English by default: replace any of its `messages` (`unsupported`, `notAllowed`,
`alreadyRegistered`, `invalidOptions`, `refused`, `failed(message)`). A form whose `data-webauthn-options` are missing, not JSON,
or without a `challenge` (or a `user.id` to register), as one of a custom `selector` can be, does not ask the browser:
it shows `invalidOptions` and goes to `app.reportError()`, so the bug of the page reaches `onError`.
`onError(element, { reason, message, error }, context)` shows a failure another way (a toast) instead of the
`[data-webauthn-error]` element, and `webauthn({ beforeSubmit })` runs right before the native `submit()`, which fires
no `submit` event (release a leave-the-page guard there). Options are read with the browser's
`PublicKeyCredential.parseCreationOptionsFromJSON()` / `parseRequestOptionsFromJSON()` and the answer written with its
`toJSON()` when it has them; without them (iOS before 18.4), or when the parser refuses padded base64, the listeners
decode base64url themselves.

`passkeyLogin()` knows no server: `getOptions(element, signal)` fetches the options of a new login (a fresh challenge,
no allowed credentials, binary values in base64url) and `verify(credential, element, signal)` sends the browser's answer,
resolving to where to go once signed in (`null`: this page again) or `false` when the server refuses the passkey
(`refused`). By default they use two URLs on the element: `data-passkey-login-options` is POSTed `{}` and answers the
options as JSON, `data-passkey-login-result` is POSTed the answer and answers 2xx `{"location": "…"}`, or a 4xx to
refuse (the shape of `web-auth/webauthn-symfony-bundle`'s firewall authenticator behind a JSON success handler). When
`getClientCapabilities()` (or `isConditionalMediationAvailable()`) says the browser has passkey autofill, a conditional
request waits on connect; a browser that answers neither is not asked. The button is shown once the browser has
WebAuthn; its click aborts the conditional request, waits for it to settle, then asks through the browser's dialog.
After the user acted (a refused passkey, a closed dialog) the conditional request starts again; one whose options failed
to load goes to `app.reportError()` and is not retried. `onSuccess(location)` defaults to `window.location.assign()`.
Unmounting the element aborts the pending request, so a navigation that unmounts the page (Turbo's `TurboHandler` does on
`turbo:before-cache`) ends it.

```html
<form method="post" data-passkey-login data-passkey-login-options="/login/passkey/options" data-passkey-login-result="/login/passkey">
    <button type="button" data-passkey-login-button hidden>Se connecter avec une clé d’accès</button>
    <p data-webauthn-error hidden></p>
    <input type="email" name="email" autocomplete="username webauthn">
    …
</form>
```

### Testing

`@silarhi/app-js/testing` brings no test runner of its own: reset its fixtures from yours.

```js
import { connectListener, mountFixture, resetFixtures } from '@silarhi/app-js/testing'
import { afterEach, expect, it } from 'vitest'
import autosubmit from '../listeners/autosubmit'

afterEach(resetFixtures) // unmounts the fixtures' apps (listeners bound to `document` too) and empties the body

it('submits on change', () => {
    mountFixture('<form><select data-autosubmit></select></form>', { listeners: [autosubmit] })
    // …
})

it('cleans up', () => {
    const select = document.createElement('select')
    const cleanup = connectListener(autosubmit, select) // throws if the listener returns no cleanup
    cleanup()
})
```

`mountFixture(html, options)` renders the body, then starts and mounts an `App` built from `options`; await
`app.whenConnected()` for async connects. `connectListener(listener, element, app?)` connects one listener as
`mount()` would and returns its cleanup; `connectListenerWithoutCleanup()` is for a listener that leaves nothing to
undo, `connectListenerAsync()` for an async `connect`. Without `app`, a bare one is passed.

## Release

Add the version's section to [CHANGELOG.md](CHANGELOG.md) and merge it, then publish a GitHub Release whose tag is that
version (`v1.2.3`) on `main`: the `Publish` workflow builds the package and publishes it to npm with provenance, with
the version taken from the tag, so never bump `package.json` by hand. A failed publish can be re-run with "Run
workflow" on the existing tag; a version already on npm is skipped.

## License

MIT
