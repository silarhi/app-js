/*
 * This file is part of the @silarhi/app-js package.
 *
 * (c) SILARHI <dev@silarhi.fr>
 *
 * This source file is subject to the MIT license that is bundled
 * with this source code in the file LICENSE.
 */

import { afterEach, describe, expect, it, type Mock, vi } from 'vitest'
import { byId } from '../src'
import { passkeyLogin, type WebauthnRequestOptionsJson } from '../src/listeners'
import { mountFixture, resetFixtures } from '../src/testing'

afterEach(() => {
    resetFixtures()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
})

const PAGE =
    '<form id="login" data-passkey-login data-passkey-login-options="/login/passkey/options" data-passkey-login-result="/login/passkey">' +
    '<input id="email" autocomplete="username webauthn">' +
    '<button id="passkey" type="button" data-passkey-login-button hidden>Passkey</button>' +
    '<p id="error" data-webauthn-error hidden></p></form>'

const OPTIONS: WebauthnRequestOptionsJson = { challenge: 'AQID', allowCredentials: [], userVerification: 'required' }

class FakeAssertion {
    id = 'cred'
    type = 'public-key'
    rawId = new Uint8Array([1]).buffer
    response = {
        clientDataJSON: new Uint8Array([1]).buffer,
        authenticatorData: new Uint8Array([2]).buffer,
        signature: new Uint8Array([3]).buffer,
        userHandle: new Uint8Array([4]).buffer,
    }
    static conditionalGet: boolean | undefined = true
    static getClientCapabilities = vi.fn(async () => ({ conditionalGet: FakeAssertion.conditionalGet }))
}

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

/** The server: options at once, then `result` for the passkey */
const stubServer = (result: () => Response = () => json({ location: '/dashboard' })) => {
    const fetchMock = vi.fn(async (url: string | URL, _init?: RequestInit) =>
        String(url).endsWith('/options') ? json(OPTIONS) : result()
    )
    vi.stubGlobal('fetch', fetchMock)

    return fetchMock
}

type Get = Mock<(options: CredentialRequestOptions) => Promise<unknown>>

/** A conditional request waits for its abort; a modal one settles as `modal` says */
const stubBrowser = (modal: () => Promise<unknown> = async () => new FakeAssertion(), conditional = modal): Get => {
    const get: Get = vi.fn(async (options: CredentialRequestOptions) => {
        if (options.mediation === 'conditional') {
            return conditional === modal ? untilAborted(options.signal) : conditional()
        }

        return modal()
    })
    vi.stubGlobal('PublicKeyCredential', FakeAssertion)
    vi.stubGlobal('navigator', { ...navigator, credentials: { get } })

    return get
}

const untilAborted = (signal?: AbortSignal | null) =>
    new Promise((_resolve, reject) =>
        signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
    )

const button = () => byId('passkey') as HTMLButtonElement
const error = () => byId('error') as HTMLElement
const mediations = (get: Get) => get.mock.calls.map(([options]) => options.mediation ?? 'modal')
const settle = () => new Promise((resolve) => setTimeout(resolve))

describe('passkeyLogin', () => {
    it('signs in from the autofill: fresh options, no allowed credentials, then the location answered', async () => {
        FakeAssertion.conditionalGet = true
        const fetchMock = stubServer()
        const get = stubBrowser(
            async () => new FakeAssertion(),
            async () => new FakeAssertion()
        )
        const onSuccess = vi.fn()
        mountFixture(PAGE, { listeners: [passkeyLogin({ onSuccess })] })

        await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce())

        expect(onSuccess.mock.calls[0][0]).toBe('/dashboard')
        expect(onSuccess.mock.calls[0][1]).toBe(byId('login'))
        expect(button().hidden).toBe(false)
        const publicKey = get.mock.calls[0][0].publicKey as PublicKeyCredentialRequestOptions
        expect(get.mock.calls[0][0].mediation).toBe('conditional')
        expect([...new Uint8Array(publicKey.challenge as ArrayBuffer)]).toEqual([1, 2, 3])
        expect(publicKey.allowCredentials).toEqual([])
        expect(publicKey.userVerification).toBe('required')
        expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([
            ['/login/passkey/options', 'POST', '{}'],
            [
                '/login/passkey',
                'POST',
                JSON.stringify({
                    id: 'cred',
                    type: 'public-key',
                    rawId: 'AQ',
                    response: { clientDataJSON: 'AQ', authenticatorData: 'Ag', signature: 'Aw', userHandle: 'BA' },
                }),
            ],
        ])
    })

    it('goes to the location by default, the current page when the server names none', async () => {
        FakeAssertion.conditionalGet = false
        stubServer(() => json({ location: '#signed-in' }))
        stubBrowser()
        mountFixture(PAGE, { listeners: [passkeyLogin()] })

        button().click()
        await vi.waitFor(() => expect(window.location.hash).toBe('#signed-in'))

        resetFixtures()
        stubServer(() => new Response(null, { status: 204 }))
        const onSuccess = vi.fn()
        mountFixture(PAGE, { listeners: [passkeyLogin({ onSuccess })] })
        button().click()

        await vi.waitFor(() =>
            expect(onSuccess).toHaveBeenCalledWith(window.location.href, expect.anything(), expect.anything())
        )
    })

    it('aborts the autofill request before its button asks through the dialog', async () => {
        FakeAssertion.conditionalGet = true
        stubServer()
        const get = stubBrowser()
        const onSuccess = vi.fn()
        mountFixture(PAGE, { listeners: [passkeyLogin({ onSuccess })] })
        await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
        const conditionalSignal = get.mock.calls[0][0].signal as AbortSignal

        button().click()

        await vi.waitFor(() => expect(onSuccess).toHaveBeenCalledOnce())
        expect(conditionalSignal.aborted).toBe(true)
        expect(mediations(get)).toEqual(['conditional', 'modal'])
    })

    it('says the server refused the passkey, then waits in the autofill again', async () => {
        FakeAssertion.conditionalGet = true
        stubServer(() => json({ error: 'Invalid user verification' }, 401))
        const get = stubBrowser()
        const onSuccess = vi.fn()
        mountFixture(PAGE, {
            listeners: [passkeyLogin({ onSuccess, messages: { refused: 'Clé refusée.' } })],
        })
        await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())

        button().click()

        await vi.waitFor(() => expect(mediations(get)).toEqual(['conditional', 'modal', 'conditional']))
        expect(error().textContent).toBe('Clé refusée.')
        expect(error().hidden).toBe(false)
        expect(onSuccess).not.toHaveBeenCalled()
    })

    it('hands its failures to onError: a closed dialog, a server down after the user acted', async () => {
        FakeAssertion.conditionalGet = false
        stubServer(() => new Response('Oops', { status: 500 }))
        const get = stubBrowser(async () => {
            throw new DOMException('Cancelled', 'NotAllowedError')
        })
        const onError = vi.fn()
        mountFixture(PAGE, { listeners: [passkeyLogin({ onError })] })

        button().click()
        await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
        expect(onError.mock.calls[0][1]).toMatchObject({ reason: 'notAllowed' })

        get.mockImplementation(async () => new FakeAssertion())
        button().click()
        await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(2))
        expect(onError.mock.calls[1][1]).toMatchObject({ reason: 'failed', message: 'The passkey failed: HTTP 500' })
        expect(error().hidden).toBe(true)
    })

    it('shows nothing when the browser aborts the dialog by itself', async () => {
        FakeAssertion.conditionalGet = false
        stubServer()
        stubBrowser(async () => {
            throw new DOMException('Aborted', 'AbortError')
        })
        const onError = vi.fn()
        mountFixture(PAGE, { listeners: [passkeyLogin({ onError })] })

        button().click()
        await settle()
        await settle()

        expect(onError).not.toHaveBeenCalled()
    })

    it('reports an autofill request that fails before the user acted, shows nothing, and does not retry', async () => {
        FakeAssertion.conditionalGet = true
        const fetchMock = vi.fn(async () => new Response('Oops', { status: 500 }))
        vi.stubGlobal('fetch', fetchMock)
        const get = stubBrowser()
        const onError = vi.fn()
        mountFixture(PAGE, { listeners: [passkeyLogin()], onError })

        await vi.waitFor(() => expect(onError).toHaveBeenCalledOnce())
        await settle()

        expect(onError.mock.calls[0][1]).toMatchObject({ type: 'connect', element: byId('login') })
        expect(fetchMock).toHaveBeenCalledOnce()
        expect(get).not.toHaveBeenCalled()
        expect(error().hidden).toBe(true)
    })

    it('starts the autofill again after an empty answer from the dialog', async () => {
        FakeAssertion.conditionalGet = true
        stubServer()
        const get = stubBrowser(async () => null)
        mountFixture(PAGE, { listeners: [passkeyLogin()] })
        await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())

        button().click()

        await vi.waitFor(() => expect(mediations(get)).toEqual(['conditional', 'modal', 'conditional']))
    })

    it('stops the autofill request that answered nothing', async () => {
        FakeAssertion.conditionalGet = true
        stubServer()
        const get = stubBrowser(
            async () => new FakeAssertion(),
            async () => null
        )
        mountFixture(PAGE, { listeners: [passkeyLogin()] })

        await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
        await settle()

        expect(get).toHaveBeenCalledOnce()
    })

    it.each([
        ['getClientCapabilities() says no', false, undefined, 0],
        ['getClientCapabilities() does not know, isConditionalMediationAvailable() says yes', undefined, true, 1],
        ['neither answers', undefined, undefined, 0],
    ])('asks the autofill only when the browser has it: %s', async (_case, capability, available, calls) => {
        FakeAssertion.conditionalGet = capability
        stubServer()
        const get = stubBrowser()
        vi.stubGlobal(
            'PublicKeyCredential',
            class extends FakeAssertion {
                static isConditionalMediationAvailable = available === undefined ? undefined : async () => available
            }
        )
        mountFixture(PAGE, { listeners: [passkeyLogin()] })
        await settle()
        await settle()

        expect(get).toHaveBeenCalledTimes(calls)
    })

    it('takes a browser whose capabilities throw as one without autofill', async () => {
        stubServer()
        const get = stubBrowser()
        vi.stubGlobal(
            'PublicKeyCredential',
            class extends FakeAssertion {
                static getClientCapabilities = vi.fn(async () => {
                    throw new Error('Broken')
                })
            }
        )
        mountFixture(PAGE, { listeners: [passkeyLogin()] })
        await settle()

        expect(get).not.toHaveBeenCalled()
        expect(button().hidden).toBe(false)
    })

    it.each([
        ['an unmount', () => resetFixtures()],
        ['turbo:before-visit', () => document.dispatchEvent(new Event('turbo:before-visit'))],
        ['turbo:before-cache', () => document.dispatchEvent(new Event('turbo:before-cache'))],
    ])('aborts the pending request on %s, and starts no other', async (_case, leave) => {
        FakeAssertion.conditionalGet = true
        stubServer()
        const get = stubBrowser()
        mountFixture(PAGE, { listeners: [passkeyLogin()] })
        await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())

        leave()
        await settle()
        await settle()

        expect((get.mock.calls[0][0].signal as AbortSignal).aborted).toBe(true)
        expect(get).toHaveBeenCalledOnce()
    })

    it('starts no autofill request when the page is left while the browser answers its capabilities', async () => {
        FakeAssertion.conditionalGet = true
        stubServer()
        const get = stubBrowser()
        mountFixture(PAGE, { listeners: [passkeyLogin()] })

        document.dispatchEvent(new Event('turbo:before-cache'))
        await settle()

        expect(get).not.toHaveBeenCalled()
    })

    it('leaves the button hidden in a browser without WebAuthn', async () => {
        const fetchMock = stubServer()
        vi.stubGlobal('PublicKeyCredential', undefined)
        mountFixture(PAGE, { listeners: [passkeyLogin()] })
        await settle()

        expect(button().hidden).toBe(true)
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('works without a button: the autofill alone', async () => {
        FakeAssertion.conditionalGet = true
        stubServer()
        const get = stubBrowser()
        mountFixture(PAGE.replace(/<button[^>]+>Passkey<\/button>/, ''), { listeners: [passkeyLogin()] })

        await vi.waitFor(() => expect(get).toHaveBeenCalledOnce())
    })

    it('talks to any server through getOptions and verify, without URLs on the element', async () => {
        FakeAssertion.conditionalGet = false
        const fetchMock = stubServer()
        stubBrowser()
        const getOptions = vi.fn(async (_element: HTMLElement, _signal: AbortSignal) => OPTIONS)
        const verify = vi.fn(
            async (_credential: object, _element: HTMLElement, _signal: AbortSignal): Promise<string | null | false> =>
                false
        )
        const onSuccess = vi.fn()
        mountFixture(PAGE.replace(/ data-passkey-login-(options|result)="[^"]+"/g, ''), {
            listeners: [passkeyLogin({ getOptions, verify, onSuccess })],
        })

        button().click()
        await vi.waitFor(() => expect(error().textContent).toBe('This passkey could not sign you in.'))
        expect(getOptions.mock.calls[0][0]).toBe(byId('login'))
        expect(getOptions.mock.calls[0][1]).toBeInstanceOf(AbortSignal)
        expect(verify.mock.calls[0][0]).toMatchObject({ id: 'cred', rawId: 'AQ' })

        verify.mockResolvedValue(null)
        button().click()
        await vi.waitFor(() =>
            expect(onSuccess).toHaveBeenCalledWith(window.location.href, byId('login'), expect.anything())
        )
        expect(fetchMock).not.toHaveBeenCalled()
    })

    it('reports an element without its URLs', () => {
        stubBrowser()
        const onError = vi.fn()
        mountFixture('<div id="login" data-passkey-login data-passkey-login-options="/options"></div>', {
            listeners: [passkeyLogin()],
            onError,
        })

        expect(onError).toHaveBeenCalledWith(
            new Error(
                'A passkey login needs its data-passkey-login-options and data-passkey-login-result, or getOptions and verify.'
            ),
            expect.objectContaining({ type: 'connect' })
        )
    })
})
