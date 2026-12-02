/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

import { on } from '../dom'
import { HttpError, sendJson } from '../http'
import type { ConnectContext, Listener } from '../types'
import {
    decodeRequestOptions,
    encodeCredential,
    failureOf,
    hasConditionalMediation,
    hasWebauthn,
    hideFailure,
    showFailure,
    WEBAUTHN_MESSAGES,
    type WebauthnErrorHandler,
    type WebauthnMessages,
    type WebauthnRequestOptionsJson,
} from './webauthnSupport'

export interface PasskeyLoginOptions {
    /** Default `[data-passkey-login]`. */
    selector?: string
    messages?: Partial<WebauthnMessages>
    /** Shows a failure. Default: its message in the element's `[data-webauthn-error]`, unhidden. */
    onError?: WebauthnErrorHandler<HTMLElement>
    /** Once signed in, given where to go. Default: `window.location.assign()`. */
    onSuccess?: (location: string, element: HTMLElement, context: ConnectContext) => void
    /**
     * Fetches the options of a new login: a fresh challenge, no allowed
     * credentials, binary values in base64url. Default: POSTs `{}` to the
     * element's `data-passkey-login-options` and reads the JSON answer.
     */
    getOptions?: (element: HTMLElement, signal: AbortSignal) => Promise<WebauthnRequestOptionsJson>
    /**
     * Sends the browser's answer (JSON, binary values in base64url); resolves
     * to where to go once signed in (`null`: this page again), or `false` when
     * the server refuses the passkey. Default: POSTs it to the element's
     * `data-passkey-login-result`, reads `location` from a 2xx JSON answer, and
     * takes a 4xx as refused.
     */
    verify?: (credential: object, element: HTMLElement, signal: AbortSignal) => Promise<string | null | false>
}

/** `conditional`: the autofill of the email field; `modal`: the browser's own dialog, after a click */
type Mediation = 'conditional' | 'modal'

/**
 * Sign in with a passkey, no password. The server is reached through
 * `getOptions` and `verify`; by default, two URLs on the element:
 *
 * - `data-passkey-login-options`: POSTed `{}`, answers the request options (a
 *   fresh challenge, `allowCredentials: []`)
 * - `data-passkey-login-result`: POSTed the browser's answer, answers 2xx
 *   `{"location": "…"}` once signed in, 4xx when it refuses the passkey
 *
 * When the browser has passkey autofill, a conditional request starts on
 * connect: the user picks a passkey in the field with
 * `autocomplete="username webauthn"`. A click on `[data-passkey-login-button]`
 * (render it `hidden`: it is shown when the browser has WebAuthn) aborts that
 * request, then asks through the browser's dialog: for browsers without
 * autofill, and for security keys. Every request fetches fresh options.
 *
 * After the user acted (picked a passkey the server refused, closed the
 * dialog), the conditional request starts again. A conditional request that
 * fails before that (its options did not load) is reported through
 * `app.reportError()`, not shown, and not retried.
 *
 * Unmounting the element, `turbo:before-visit` and `turbo:before-cache` abort
 * the pending request; a page Turbo shows again connects a new one.
 */
export function passkeyLogin({
    selector = '[data-passkey-login]',
    messages = {},
    onError = showFailure,
    onSuccess = (location) => window.location.assign(location),
    getOptions,
    verify,
}: PasskeyLoginOptions = {}): Listener<HTMLElement> {
    const text = { ...WEBAUTHN_MESSAGES, ...messages }

    const listener: Listener<HTMLElement> = {
        selector,
        connect(element, context) {
            const optionsUrl = element.dataset.passkeyLoginOptions
            const resultUrl = element.dataset.passkeyLoginResult
            if ((!getOptions && !optionsUrl) || (!verify && !resultUrl)) {
                throw new Error(
                    'A passkey login needs its data-passkey-login-options and data-passkey-login-result, or getOptions and verify.'
                )
            }
            const fetchOptions = getOptions ?? (async (_element, signal) => postOptions(String(optionsUrl), signal))
            const sendAnswer =
                verify ?? (async (credential, _element, signal) => postAnswer(String(resultUrl), credential, signal))
            if (!hasWebauthn()) {
                return () => undefined
            }

            const button = element.querySelector<HTMLElement>('[data-passkey-login-button]')
            if (button) {
                button.hidden = false
            }

            let controller = new AbortController()
            // The browser refuses a new request until the aborted one has settled: each waits for the previous
            let pending: Promise<void> = Promise.resolve()

            /** One request; `true` once the user acted on it, so the conditional request may start again */
            const attempt = async (mediation: Mediation, signal: AbortSignal): Promise<boolean> => {
                let acted = mediation === 'modal'
                try {
                    const credential = await navigator.credentials.get({
                        publicKey: decodeRequestOptions(await fetchOptions(element, signal)),
                        mediation: mediation === 'conditional' ? 'conditional' : undefined,
                        signal,
                    })
                    if (!(credential instanceof PublicKeyCredential)) {
                        return acted
                    }
                    acted = true
                    hideFailure(element)
                    const location = await sendAnswer(encodeCredential(credential), element, signal)
                    if (location === false) {
                        onError(element, { reason: 'refused', message: text.refused }, context)
                        return true
                    }
                    onSuccess(location ?? window.location.href, element, context)

                    return false
                } catch (error) {
                    if (signal.aborted) {
                        return false
                    }
                    if (!acted) {
                        context.app.reportError(error, { type: 'connect', listener, element })
                        return false
                    }
                    const failure = failureOf(error, false, text)
                    if (failure) {
                        onError(element, failure, context)
                    }

                    return true
                }
            }

            const start = (mediation: Mediation) => {
                controller.abort()
                const current = new AbortController()
                controller = current
                pending = pending.then(async () => {
                    if (!current.signal.aborted && (await attempt(mediation, current.signal))) {
                        startConditional(current)
                    }
                })
            }

            /** The conditional request, unless `after` was replaced meanwhile (a click, an unmount) */
            const startConditional = (after: AbortController) => {
                hasConditionalMediation().then((available) => {
                    if (available && controller === after && !after.signal.aborted) {
                        start('conditional')
                    }
                })
            }

            const abort = () => controller.abort()
            const offs = [on(document, 'turbo:before-visit', abort), on(document, 'turbo:before-cache', abort)]
            if (button) {
                offs.push(
                    on(button, 'click', (event) => {
                        event.preventDefault()
                        hideFailure(element)
                        start('modal')
                    })
                )
            }

            startConditional(controller)

            return () => {
                for (const off of offs) {
                    off()
                }
                abort()
            }
        },
    }

    return listener
}

/** The default `getOptions`: POSTs `{}`, reads the JSON answer */
async function postOptions(url: string, signal: AbortSignal): Promise<WebauthnRequestOptionsJson> {
    return (await sendJson<WebauthnRequestOptionsJson>('POST', url, {}, { signal })) as WebauthnRequestOptionsJson
}

/** The default `verify`: POSTs the answer, reads `location`; a 4xx is a refusal */
async function postAnswer(url: string, credential: object, signal: AbortSignal): Promise<string | null | false> {
    try {
        const result = await sendJson<{ location?: unknown }>('POST', url, credential, { signal })

        return typeof result?.location === 'string' ? result.location : null
    } catch (error) {
        if (error instanceof HttpError && error.status >= 400 && error.status < 500) {
            return false
        }
        throw error
    }
}
