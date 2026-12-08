import { useId } from 'react'
import { cn } from '@/lib/shared/utils'

const LOGO_WIDTH = 30
const LOGO_HEIGHT = 41

const BACK_COVER_OUTER_PATH =
  'M1.99999 37V12C1.99998 9.99999 2.99999 8.99999 4.99999 8.99999H26C28 8.99999 29 9.99999 29 12V37C29 39 28 40 26 40H4.99999C2.99999 40 1.99999 39 1.99999 37Z'

const BACK_COVER_PAGE_PATH =
  'M4.00004 36V13.0941C4.00002 11.5 4.50002 11 6.00004 11H25C26.5 11 27 11.5 27 13.0941V36C27 37.5 26.5 38 25 38H6.00004C4.5 38 4.00004 37.5 4.00004 36Z'

const FRONT_COVER_OUTER_PATH =
  'M2 34V8C2 6.00001 3 5.50001 5 5C7 4.49999 21 1.50001 23 1C25 0.499986 26 1.99999 26 4V30C26 32 25.0085 32.525 23 33C23 33 7 36.5 5 37C3 37.5 1.99994 36 2 34Z'

const FRONT_COVER_PAGE_PATH =
  'M6 7C7.49994 6.49999 22 3.5 22 3.5C23.5682 3.14627 24 3.50001 24 5V29C24 30.5 23.5 30.5 22.5 31C21.5 31.5 7.5 34.5 6 35C4.5 35.5 4 34.5 4 33V9C3.99347 7.58488 4.50006 7.50001 6 7Z'

const BITCOIN_MARK_PATH =
  'M12.4065 8.35622C12.4494 8.34426 12.4521 8.34781 12.4904 8.36118C12.515 8.43712 12.4993 8.89004 12.4975 8.99963C12.4854 9.75813 12.498 10.5074 12.5029 11.2612C12.6733 11.1904 12.9285 11.1446 13.1083 11.096C13.3808 11.0223 13.6634 10.9357 13.9344 10.875C13.9009 10.6008 13.9319 10.0138 13.9339 9.69702C13.9375 9.11708 13.9304 8.54041 13.9352 7.96109C14.155 7.88129 15.6406 7.48509 15.8029 7.48761C15.8603 7.5536 15.8449 10.0399 15.8457 10.3934C16.2588 10.3222 16.6299 10.2638 17.0395 10.2277C19.177 10.0337 20.7143 11.4779 20.2541 13.9037C20.0539 14.9591 19.5399 15.6939 18.7321 16.4473C18.9314 16.5135 19.0911 16.5171 19.2955 16.5573C19.529 16.6032 19.8359 16.73 20.0307 16.8502C20.7217 17.2767 21.0826 18.0791 21.1704 18.977C21.2797 20.0941 21.1 21.4168 20.3881 22.5285C20.155 22.8341 19.8717 23.3112 19.5948 23.5645C18.7685 24.3201 17.7803 24.8766 16.814 25.2167C16.4825 25.3332 16.1857 25.4151 15.8736 25.5295C15.8351 25.8467 15.8473 26.319 15.8467 26.6396L15.844 28.4237C15.6379 28.448 14.9551 28.6482 14.7112 28.7153C14.4464 28.7954 14.1949 28.8564 13.9275 28.9487C13.9229 27.9793 13.9277 27.0071 13.9421 26.0328C13.6862 26.1345 12.8114 26.3453 12.5323 26.4104C12.4837 27.0285 12.4939 27.7171 12.4943 28.3268C12.4945 28.6268 12.4877 29.0269 12.5243 29.306C11.8945 29.4545 11.1654 29.7031 10.5746 29.8269C10.5827 29.2819 10.585 28.7385 10.5814 28.1969C10.5808 27.8028 10.5892 27.2996 10.5539 26.9239C10.2748 27.0402 7.14694 27.871 7.02121 27.8589C6.94208 27.7298 7.1935 25.9744 7.19866 25.6221C7.65155 25.4614 8.12842 25.3893 8.59057 25.2038C9.13721 25.0079 9.2774 24.7167 9.27943 24.1635C9.28844 21.7013 9.16271 19.2802 9.21435 16.803C9.22659 16.2166 9.47076 14.7987 9.01061 14.5187C8.64918 14.2987 7.47825 14.6974 7.00878 14.8756C7.0008 14.7972 6.99936 14.7235 7.00022 14.6423C7.0069 14.0054 6.99717 13.3695 7.0147 12.7301C7.26244 12.6881 7.69558 12.5594 7.95678 12.4888L9.63535 12.0369C9.95265 11.9489 10.2672 11.8399 10.5836 11.7688C10.5303 10.8311 10.5888 9.81172 10.5782 8.86114C11.1788 8.67327 11.8037 8.53233 12.4065 8.35622ZM12.4947 24.1569C13.3286 23.933 14.1649 23.7328 14.9986 23.4624C15.6517 23.2506 16.3149 22.8641 16.8543 22.3331C16.965 22.1712 17.1149 21.9682 17.2067 21.8055C17.4981 21.2889 17.5414 20.7368 17.4987 20.2309C17.4526 19.6834 17.306 19.4251 16.8985 19.1725C15.8631 18.5307 14.469 19.0782 13.2057 19.3976C12.9726 19.4565 12.7387 19.5369 12.5077 19.5819C12.4905 20.5964 12.4849 21.608 12.4909 22.6165C12.4923 23.0404 12.5243 23.7616 12.4947 24.1569ZM12.5058 17.5743C12.5925 17.5519 12.6882 17.5315 12.7741 17.5051C13.9018 17.1595 15.3116 17.0761 16.2057 15.955C16.5716 15.5303 16.8379 15.0531 16.8589 14.5372C16.9263 12.8756 15.5439 12.6733 14.1847 13.0455C13.7548 13.1632 13.2925 13.2728 12.8584 13.4016C12.7593 13.431 12.6351 13.4715 12.5373 13.4898C12.4868 13.6459 12.466 17.2658 12.5058 17.5743Z'

const coverClassName = 'fill-[var(--design-text-regular)]'
const backPageClassName = 'fill-[var(--design-elevation-2)]'
const frontPageClassName = 'fill-[var(--design-elevation-5)]'
const markClassName =
  'fill-[var(--design-special-bitcoin)] stroke-[var(--design-special-bitcoin-stroke)]'

/** Figma uses a 1px outside stroke. A 2px centered stroke under the fill leaves that 1px visible. */
const OUTSIDE_STROKE_WIDTH = 2

const INNER_SHADOW_ALPHA_MATRIX = '0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0'
const HIGHLIGHT_SHADOW_COLOR_MATRIX = '0 0 0 0 1 0 0 0 0 1 0 0 0 0 1 0 0 0 0.4 0'
const SHADE_SHADOW_COLOR_MATRIX =
  '0 0 0 0 0.704941 0 0 0 0 0.530353 0 0 0 0 0.187765 0 0 0 0.4 0'

export function DesignAppLogo({ className }: { className?: string }) {
  const innerShadowFilterId = `app-logo-mark-shadow${useId().replace(/:/g, '')}`

  return (
    <svg
      data-slot="design-app-logo"
      viewBox={`0 0 ${LOGO_WIDTH} ${LOGO_HEIGHT}`}
      width={LOGO_WIDTH}
      height={LOGO_HEIGHT}
      aria-hidden
      overflow="visible"
      className={cn('h-[41px] w-[30px] shrink-0', className)}
    >
      <path d={BACK_COVER_OUTER_PATH} className={coverClassName} />
      <path d={BACK_COVER_PAGE_PATH} className={backPageClassName} />
      <path d={FRONT_COVER_OUTER_PATH} className={coverClassName} />
      <path d={FRONT_COVER_PAGE_PATH} className={frontPageClassName} />
      <path
        d={BITCOIN_MARK_PATH}
        className={markClassName}
        strokeWidth={OUTSIDE_STROKE_WIDTH}
        strokeLinejoin="miter"
        strokeMiterlimit={4}
        paintOrder="stroke fill"
        filter={`url(#${innerShadowFilterId})`}
      />
      <defs>
        <filter
          id={innerShadowFilterId}
          x="-20%"
          y="-20%"
          width="140%"
          height="140%"
          colorInterpolationFilters="sRGB"
        >
          <feFlood floodOpacity="0" result="BackgroundImageFix" />
          <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
          <feColorMatrix
            in="SourceAlpha"
            type="matrix"
            values={INNER_SHADOW_ALPHA_MATRIX}
            result="hardAlpha"
          />
          <feOffset dx="-0.186645" dy="0.186645" />
          <feGaussianBlur stdDeviation="0.0933225" />
          <feComposite in2="hardAlpha" operator="arithmetic" k2="-1" k3="1" />
          <feColorMatrix type="matrix" values={HIGHLIGHT_SHADOW_COLOR_MATRIX} />
          <feBlend in2="shape" result="highlightShadow" />
          <feColorMatrix
            in="SourceAlpha"
            type="matrix"
            values={INNER_SHADOW_ALPHA_MATRIX}
            result="hardAlpha"
          />
          <feOffset dx="0.186645" dy="-0.186645" />
          <feGaussianBlur stdDeviation="0.0933225" />
          <feComposite in2="hardAlpha" operator="arithmetic" k2="-1" k3="1" />
          <feColorMatrix type="matrix" values={SHADE_SHADOW_COLOR_MATRIX} />
          <feBlend in2="highlightShadow" />
        </filter>
      </defs>
    </svg>
  )
}
