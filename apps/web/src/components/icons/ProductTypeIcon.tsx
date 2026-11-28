import { ProductType } from "@vippin/core/models/product";
import { Package, type LucideIcon } from "lucide-react";

interface ProductTypeIconProps {
    type: ProductType;
}

const ICONS: Record<ProductType, LucideIcon> = { physical: Package };

export default function ProductTypeIcon({ type }: ProductTypeIconProps) {
    const Icon = ICONS[type] ?? Package;

    return (
        <span className="flex size-12 shrink-0 items-center justify-center rounded-xl border border-border bg-secondary text-secondary-foreground">
            <Icon className="size-6" />
        </span>

    )

}