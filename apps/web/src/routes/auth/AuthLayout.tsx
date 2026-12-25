import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

import { PRODUCT_NAME } from '../../config/product';
import { chooseLanguage, LANGUAGES } from '../../i18n';
import styles from './AuthLayout.module.css';

/** Centred card for sign-in, password reset and invitations; phone friendly. */
export function AuthLayout({
  brand = PRODUCT_NAME,
  title,
  subtitle,
  children,
  footer,
}: {
  /** Customers know the company, not the product. */
  brand?: string;
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
}) {
  const { t, i18n } = useTranslation();
  return (
    <div className={styles.page}>
      <main className={styles.card}>
        <p className={styles.product}>{brand}</p>
        <h1 className={styles.title}>{title}</h1>
        {subtitle && <p className={styles.subtitle}>{subtitle}</p>}
        <div className={styles.content}>{children}</div>
        {footer && <div className={styles.footer}>{footer}</div>}
      </main>
      <nav className={styles.languages} aria-label={t('user.language')}>
        {LANGUAGES.map((language) => (
          <button
            key={language}
            type="button"
            lang={language}
            aria-pressed={i18n.language === language}
            className={styles.language}
            onClick={() => void chooseLanguage(language)}
          >
            {t(`languages.${language}`)}
          </button>
        ))}
      </nav>
    </div>
  );
}
