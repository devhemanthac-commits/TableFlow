import * as React from 'react'
import { Slot } from '@radix-ui/react-slot'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '../../lib/utils'

const buttonVariants = cva('inline-flex items-center justify-center gap-2 rounded-lg text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 disabled:pointer-events-none disabled:opacity-50', {
  variants: {
    variant: {
      default: 'bg-[#184b3a] text-white hover:bg-[#103828]',
      outline: 'border border-[#cfdbd4] bg-white text-[#254139] hover:bg-[#eef3ec]',
      ghost: 'text-[#315346] hover:bg-[#e8efe9]',
      danger: 'border border-[#ddbaaf] text-[#91432e] bg-white hover:bg-[#f9ebe4]',
    },
    size: { default: 'min-h-11 px-4 py-2', sm: 'min-h-9 px-3 py-1.5', icon: 'h-10 w-10' },
  },
  defaultVariants: { variant: 'default', size: 'default' },
})
type Props = React.ButtonHTMLAttributes<HTMLButtonElement> & VariantProps<typeof buttonVariants> & { asChild?: boolean }
export const Button = React.forwardRef<HTMLButtonElement, Props>(function Button({ className, variant, size, asChild = false, ...props }, ref) {
  const Comp = asChild ? Slot : 'button'
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />
})
