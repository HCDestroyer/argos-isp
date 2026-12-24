// Sistema visual Argos (docs/sistema-visual.md): tema de Nuxt UI sobre la identidad "vidrio y luz"
// con el color de marca índigo eléctrico (decisión del PM). Los tonos concretos por modo (contraste
// AA en claro y oscuro) y los tokens `--ax-*` se fijan en assets/css/main.css.
export default defineAppConfig({
    ui: {
        colors: {
            // Un único color de marca: índigo eléctrico; el cian acompaña como secundario.
            primary: 'indigo',
            secondary: 'cyan',
            success: 'green',
            // Celeste (auditoría 30 nov): «información» no se confunde con el índigo de la marca.
            info: 'sky',
            warning: 'amber',
            error: 'red',
            neutral: 'slate',
        },
        button: {
            slots: {
                // Pastilla (radio completo), como el resto del sistema; transición suave de color.
                base: 'cursor-pointer rounded-full transition-colors disabled:cursor-not-allowed aria-disabled:cursor-not-allowed',
            },
            compoundVariants: [
                {
                    color: 'primary',
                    variant: 'solid',
                    // hover/active más oscuro en claro y al 90 % en oscuro (Nuxt UI aclara al 75 %: el
                    // texto quedaba por debajo de AA). El halo NO va aquí: el panel tiene varias acciones
                    // sólidas por vista y solo una lleva luz, con la clase `glow-brand`.
                    class:
                        'hover:bg-(--ui-color-primary-700) active:bg-(--ui-color-primary-800) dark:hover:bg-primary/90 dark:active:bg-primary/90',
                },
                // Botones soft/subtle de estado (Cobrar en las filas, avisos): tinte 100 y texto 700 de la
                // paleta viva, que pasan AA; el `color/10` de Nuxt UI no llega a 4,5:1 con el texto 700.
                {
                    color: 'success',
                    variant: ['soft', 'subtle'],
                    class: 'bg-(--ax-success-fondo) text-(--ax-success-texto) hover:bg-(--ax-success-fondo) hover:brightness-[0.97] active:bg-(--ax-success-fondo) focus-visible:bg-(--ax-success-fondo) disabled:bg-(--ax-success-fondo) aria-disabled:bg-(--ax-success-fondo) dark:hover:brightness-110',
                },
                {
                    color: 'warning',
                    variant: ['soft', 'subtle'],
                    class: 'bg-(--ax-warning-fondo) text-(--ax-warning-texto) hover:bg-(--ax-warning-fondo) hover:brightness-[0.97] active:bg-(--ax-warning-fondo) focus-visible:bg-(--ax-warning-fondo) disabled:bg-(--ax-warning-fondo) aria-disabled:bg-(--ax-warning-fondo) dark:hover:brightness-110',
                },
                {
                    color: 'error',
                    variant: ['soft', 'subtle'],
                    class: 'bg-(--ax-error-fondo) text-(--ax-error-texto) hover:bg-(--ax-error-fondo) hover:brightness-[0.97] active:bg-(--ax-error-fondo) focus-visible:bg-(--ax-error-fondo) disabled:bg-(--ax-error-fondo) aria-disabled:bg-(--ax-error-fondo) dark:hover:brightness-110',
                },
                {
                    color: 'info',
                    variant: ['soft', 'subtle'],
                    class: 'bg-(--ax-info-fondo) text-(--ax-info-texto) hover:bg-(--ax-info-fondo) hover:brightness-[0.97] active:bg-(--ax-info-fondo) focus-visible:bg-(--ax-info-fondo) disabled:bg-(--ax-info-fondo) aria-disabled:bg-(--ax-info-fondo) dark:hover:brightness-110',
                },
                {
                    // Rojo sólido 600 con texto blanco (4.83:1, auditoría 30 nov); 700 al pasar el puntero.
                    color: 'error',
                    variant: 'solid',
                    class: 'bg-(--ui-color-error-600) hover:bg-(--ui-color-error-700) active:bg-(--ui-color-error-800) dark:bg-error dark:hover:bg-error/90 dark:active:bg-error/90',
                },
            ],
        },
        // Paleta viva de estados (auditoría 30 nov, tokens `--ax-<estado>-*` en main.css): tinte 100,
        // texto 700 y el ícono en el tono vivo (punto 500); sin anillo, semibold y radio completo.
        badge: {
            slots: { base: 'rounded-full font-semibold' },
            compoundVariants: [
                { color: 'success', variant: ['subtle', 'soft'], class: { base: 'bg-(--ax-success-fondo) text-(--ax-success-texto) ring-0', leadingIcon: 'text-(--ax-success-punto)', trailingIcon: 'text-(--ax-success-punto)' } },
                { color: 'warning', variant: ['subtle', 'soft'], class: { base: 'bg-(--ax-warning-fondo) text-(--ax-warning-texto) ring-0', leadingIcon: 'text-(--ax-warning-punto)', trailingIcon: 'text-(--ax-warning-punto)' } },
                { color: 'error', variant: ['subtle', 'soft'], class: { base: 'bg-(--ax-error-fondo) text-(--ax-error-texto) ring-0', leadingIcon: 'text-(--ax-error-punto)', trailingIcon: 'text-(--ax-error-punto)' } },
                { color: 'info', variant: ['subtle', 'soft'], class: { base: 'bg-(--ax-info-fondo) text-(--ax-info-texto) ring-0', leadingIcon: 'text-(--ax-info-punto)', trailingIcon: 'text-(--ax-info-punto)' } },
                { color: 'neutral', variant: ['subtle', 'soft'], class: { base: 'bg-(--ax-neutral-fondo) text-(--ax-neutral-texto) ring-0', leadingIcon: 'text-(--ax-neutral-punto)', trailingIcon: 'text-(--ax-neutral-punto)' } },
            ],
        },
        // Alertas (auditoría 30 nov): fondo 50, barra de 4 px a la izquierda en el tono vivo, título
        // oscuro y texto gris oscuro (≥ 10:1); el ícono va blanco (oscuro en modo oscuro) sobre un
        // círculo sólido del tono. El círculo lo dibuja `.alerta-estado` en main.css: el ícono es una
        // máscara y no puede llevar fondo propio.
        alert: {
            slots: { title: 'font-semibold' },
            compoundVariants: [
                { color: 'success', variant: 'subtle', class: { root: 'alerta-estado alerta-success bg-(--ax-success-alerta) ring ring-inset ring-(--ax-success-fondo) shadow-[inset_4px_0_0_var(--ax-success-punto)] text-default', title: 'text-highlighted', description: 'text-toned opacity-100', icon: 'alerta-icono' } },
                { color: 'warning', variant: 'subtle', class: { root: 'alerta-estado alerta-warning bg-(--ax-warning-alerta) ring ring-inset ring-(--ax-warning-fondo) shadow-[inset_4px_0_0_var(--ax-warning-punto)] text-default', title: 'text-highlighted', description: 'text-toned opacity-100', icon: 'alerta-icono' } },
                { color: 'error', variant: 'subtle', class: { root: 'alerta-estado alerta-error bg-(--ax-error-alerta) ring ring-inset ring-(--ax-error-fondo) shadow-[inset_4px_0_0_var(--ax-error-punto)] text-default', title: 'text-highlighted', description: 'text-toned opacity-100', icon: 'alerta-icono' } },
                { color: 'info', variant: 'subtle', class: { root: 'alerta-estado alerta-info bg-(--ax-info-alerta) ring ring-inset ring-(--ax-info-fondo) shadow-[inset_4px_0_0_var(--ax-info-punto)] text-default', title: 'text-highlighted', description: 'text-toned opacity-100', icon: 'alerta-icono' } },
                { color: 'neutral', variant: 'subtle', class: { root: 'alerta-estado alerta-neutral bg-(--ax-neutral-alerta) ring ring-inset ring-(--ax-neutral-fondo) shadow-[inset_4px_0_0_var(--ax-neutral-punto)] text-default', title: 'text-highlighted', description: 'text-toned opacity-100', icon: 'alerta-icono' } },
            ],
        },
        // Tarjetas: fondo de tarjeta, borde fino y radio 12 px, casi sin sombra (`--ax-*`, igual que el portal).
        card: {
            slots: {
                root: 'rounded-(--ax-radio)',
                header: 'p-4 sm:px-5',
                body: 'p-4 sm:p-5',
                footer: 'p-4 sm:px-5',
            },
            variants: {
                variant: {
                    outline: { root: 'bg-(--hf-card) ring ring-(--ax-borde) divide-y divide-(--ax-borde)' },
                },
            },
        },
        pageCard: {
            slots: { root: 'rounded-(--ax-radio)' },
            variants: {
                variant: {
                    subtle: { root: 'bg-(--hf-card) ring ring-(--ax-borde)' },
                },
            },
        },
        // Tablas (auditoría 30 nov): sin caja propia; viven dentro de su tarjeta y la cabecera gris va
        // de borde a borde. Cabecera en versalitas, filas altas con línea fina, sin cebra. Fondo al
        // pasar el puntero y mano solo en las filas que hacen algo (Nuxt UI les pone `data-selectable`).
        table: {
            slots: {
                thead: 'bg-(--ax-cabecera-tabla)',
                th: 'px-3 py-3 text-xs font-semibold sm:px-4 uppercase tracking-[0.04em] text-muted',
                tbody: '[&>tr]:transition-colors [&>tr]:data-[selectable=true]:hover:bg-(--ax-fila-hover) [&>tr]:data-[selectable=true]:cursor-pointer',
                td: 'px-3 py-3.5 text-sm text-default sm:px-4',
                empty: 'py-10 text-center text-sm text-muted',
            },
        },
        navigationMenu: {
            compoundVariants: [
                {
                    color: 'primary',
                    variant: 'pill',
                    active: true,
                    // Ítem activo: fondo tintado del primario (≈10 %) y texto e icono primarios.
                    class: { link: 'before:bg-primary/10 font-semibold', childLink: 'before:bg-primary/10 text-primary' },
                },
            ],
        },
        // Pestañas (auditoría 30 nov): un solo estilo, segmentadas. Barra gris (`--ax-panel`), activa
        // blanca con borde fino (`--ax-pestana-activa`) y texto índigo; nunca el `bg-inverted` (negro)
        // de Nuxt UI, tampoco en el pseudo-elemento que pinta la activa antes de hidratar.
        tabs: {
            slots: {
                list: 'rounded-xl bg-(--ax-panel) p-1 gap-0.5',
                indicator: 'rounded-lg bg-(--ax-pestana-activa) shadow-xs ring ring-(--ax-pestana-borde)',
                trigger: 'cursor-pointer rounded-lg px-3 data-[state=inactive]:text-muted data-[state=active]:font-semibold',
            },
            compoundVariants: [
                {
                    color: 'neutral',
                    variant: 'pill',
                    class: {
                        indicator: 'bg-(--ax-pestana-activa)',
                        trigger: 'data-[state=active]:text-(--ax-pestana-texto) before:rounded-lg before:bg-(--ax-pestana-activa)',
                    },
                },
                {
                    color: 'primary',
                    variant: 'pill',
                    class: {
                        indicator: 'bg-(--ax-pestana-activa)',
                        trigger: 'data-[state=active]:text-(--ax-pestana-texto) before:rounded-lg before:bg-(--ax-pestana-activa)',
                    },
                },
            ],
            defaultVariants: { color: 'neutral', variant: 'pill' },
        },
        // Modales: vidrio fuerte, radio 16 px, fondo con desenfoque suave, pie con los botones a la
        // derecha. En el teléfono, hoja inferior a todo el ancho (formularios cortos con el teclado).
        modal: {
            slots: {
                overlay: 'backdrop-blur-[2px]',
                content: 'bg-(--hf-glass-strong) backdrop-blur-2xl backdrop-saturate-150 divide-(--ax-borde)',
                // El botón de cerrar de Nuxt UI es `absolute top-4 end-4`: sin reservarle su lugar, en 390 px
                // el título y la descripción largos pasaban por debajo de la X.
                header: 'gap-3 has-[>[data-slot=close]]:pe-12',
                wrapper: 'min-w-0 flex-1',
                footer: 'justify-end gap-2',
            },
            compoundVariants: [
                {
                    scrollable: false,
                    fullscreen: false,
                    class: {
                        content: 'rounded-(--ax-radio-modal) ring-(--ax-borde) shadow-(--ax-sombra-flotante) max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:translate-x-0 max-sm:translate-y-0 max-sm:w-full max-sm:max-w-none max-sm:rounded-b-none max-sm:max-h-[92dvh]',
                    },
                },
            ],
        },
        slideover: {
            slots: {
                overlay: 'backdrop-blur-[2px]',
                content: 'bg-(--hf-glass-strong) backdrop-blur-2xl backdrop-saturate-150 divide-(--ax-borde)',
                // Igual que en el modal: lugar para la X de cerrar (`absolute top-4 end-4`).
                header: 'has-[>[data-slot=close]]:pe-12',
                wrapper: 'min-w-0 flex-1',
                footer: 'justify-end gap-2',
            },
        },
        // En el teléfono, los avisos emergentes salen encima de la isla de navegación (`PanelIsla`)
        // y de la barra fija de la pantalla, si la hay (`PanelBarraAccion`, `--ax-barra-accion`).
        toaster: {
            slots: { viewport: 'mb-[calc(var(--ax-isla-reserva)+var(--ax-barra-accion,0px))]' },
        },
        toast: {
            slots: { root: 'rounded-(--ax-radio) ring-(--ax-borde)', icon: 'size-5' },
        },
        // Campos: etiqueta arriba en negrita suave, ayuda gris debajo, error en rojo con su texto.
        formField: {
            slots: {
                label: 'font-medium',
                help: 'text-muted',
                error: 'mt-1.5 flex items-center gap-1 before:content-["!"] before:inline-flex before:size-3.5 before:shrink-0 before:items-center before:justify-center before:rounded-full before:bg-error before:text-[0.625rem] before:font-bold before:text-inverted',
            },
        },
        input: {
            slots: { base: 'rounded-lg' },
        },
        select: {
            slots: { base: 'rounded-lg cursor-pointer' },
        },
        selectMenu: {
            slots: { base: 'rounded-lg cursor-pointer' },
        },
        textarea: {
            slots: { base: 'rounded-lg' },
        },
        switch: {
            slots: { base: 'cursor-pointer', label: 'cursor-pointer', description: 'text-muted' },
        },
        empty: {
            // Estado vacío: icono en pastilla del primario (sin ilustraciones pesadas).
            slots: { avatar: 'bg-primary/10 rounded-2xl [&_[data-slot=icon]]:text-primary' },
        },
        skeleton: {
            base: 'rounded-lg bg-(--ax-panel)',
        },
        popover: {
            slots: { content: 'bg-(--hf-glass-strong) backdrop-blur-2xl backdrop-saturate-150' },
        },
        dropdownMenu: {
            slots: {
                content: 'bg-(--hf-glass-strong) backdrop-blur-2xl backdrop-saturate-150',
                item: 'cursor-pointer data-disabled:cursor-not-allowed',
            },
        },
        contextMenu: {
            slots: {
                content: 'bg-(--hf-glass-strong) backdrop-blur-2xl backdrop-saturate-150',
                item: 'cursor-pointer data-disabled:cursor-not-allowed',
            },
        },
        tooltip: {
            slots: { content: 'max-w-72 h-auto whitespace-normal py-1.5' },
        },
    },
})
