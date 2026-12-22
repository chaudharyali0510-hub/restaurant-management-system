import { useEffect } from 'react';
import { useAuth } from '../context/AuthContext';

const SCRIPT_ID = 'bazm-chatwoot-sdk';

export default function ChatwootWidget({ onUnavailable } = {}) {
  const { user } = useAuth();
  const websiteToken = import.meta.env.VITE_CHATWOOT_WEBSITE_TOKEN;
  const baseUrl = String(import.meta.env.VITE_CHATWOOT_BASE_URL || 'http://localhost:3001').replace(/\/+$/, '');

  useEffect(() => {
    if (!websiteToken) {
      onUnavailable?.();
      return undefined;
    }

    window.chatwootSettings = {
      hideMessageBubble: false,
      position: 'right',
      locale: 'en',
      type: 'expanded_bubble',
      launcherTitle: 'Chat with Bazm',
    };

    const initSdk = () => {
      if (window.chatwootSDK && !window.__bazmChatwootInitialized) {
        window.__bazmChatwootInitialized = true;
        window.chatwootSDK.run({ websiteToken, baseUrl });
      }
      window.$chatwoot?.toggleBubbleVisibility('show');
    };

    const existing = document.getElementById(SCRIPT_ID);
    if (existing) {
      if (window.chatwootSDK) initSdk();
      else onUnavailable?.();
    } else {
      const script = document.createElement('script');
      script.id = SCRIPT_ID;
      script.src = `${baseUrl}/packs/js/sdk.js`;
      script.async = true;
      script.defer = true;
      script.onload = initSdk;
      script.onerror = () => {
        script.remove();
        onUnavailable?.();
      };
      document.body.appendChild(script);
    }

    return () => {
      window.$chatwoot?.toggleBubbleVisibility('hide');
    };
  }, [websiteToken, baseUrl, onUnavailable]);

  useEffect(() => {
    const syncUser = () => {
      if (!window.$chatwoot) return;
      if (user && user.role === 'customer') {
        const identifier = user._id || user.id || user.email;
        if (identifier) {
          window.$chatwoot.setUser(String(identifier), {
            email: user.email || '',
            name: user.name || '',
          });
        }
      } else {
        window.$chatwoot.reset();
      }
    };

    syncUser();
    window.addEventListener('chatwoot:ready', syncUser);
    return () => window.removeEventListener('chatwoot:ready', syncUser);
  }, [user]);

  return null;
}
