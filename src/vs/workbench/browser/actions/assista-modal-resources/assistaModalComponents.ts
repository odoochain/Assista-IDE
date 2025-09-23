// AssistaSvgContainer.ts
// Reusable components for Assista modal and steps

// import '../assista-components.css';

type PlanOption = {
  value: string;     // e.g., "silver"
  label: string;     // e.g., "Silver"
  color: "silver" | "gold" | "platinum" | "rosegold";
  checked?: boolean; // optional, for default selection
};

export class AssistaComponents {
  /**
   * Creates a styled SVG container with an image for use in modals.
   * @param imgSrc The image source URL
   * @param alt Optional alt text for the image
   */
  static createSvgContainer(imgSrc: string, alt: string = ''): HTMLDivElement {
    const svgContainer = document.createElement('div');
    svgContainer.style.display = 'flex';
    svgContainer.style.justifyContent = 'center';
    svgContainer.style.alignItems = 'center';
    svgContainer.style.marginBottom = '1.7rem';
    svgContainer.style.marginTop = '1rem';

    const svgImg = document.createElement('img');
    svgImg.src = imgSrc;
    svgImg.alt = alt;
    svgImg.style.width = '80px';
    svgImg.style.height = '80px';
    svgImg.style.display = 'block';
    svgContainer.appendChild(svgImg);

    return svgContainer;
  }

  /**
   * Creates a floating label input or select component.
   * @param type 'input' or 'select'
   * @param id The id for the input/select and label
   * @param label The label text
   * @param options Object where key is display label and value is the stored value (for select only)
   * @param inputType The type attribute for input (e.g., 'text', 'password')
   * @param required Whether the field is required
   * @param value Optional value for the input/select
   */
  static createFloatingLabelField({
    type,
    id,
    label,
    options = {},
    inputType = 'text',
    required = false,
    value
  }: {
    type: 'input' | 'select',
    id: string,
    label: string,
    options?: Record<string, string>,
    inputType?: string,
    required?: boolean,
    value?: string
  }): HTMLDivElement {
    const floatingLabelDiv = document.createElement('div');
    floatingLabelDiv.className = 'floating-label';
    floatingLabelDiv.style.width = '350px';

    let field: HTMLInputElement | HTMLSelectElement;
    if (type === 'input') {
      field = document.createElement('input');
      field.type = inputType;
      field.id = id;
      if (required) field.required = true;
      field.style.width = '100%';
      // Add explicit tabindex for proper focus management
      field.tabIndex = 0;
      field.style.pointerEvents = 'auto';
      field.style.cursor = 'text';
      if (value) {
        field.value = value;
        floatingLabelDiv.classList.add('has-value');
      } else {
        floatingLabelDiv.classList.remove('has-value');
      }
    } else {
      field = document.createElement('select');
      field.id = id;
      if (required) field.required = true;
      // Add explicit tabindex for proper focus management
      field.tabIndex = 0;
      field.style.pointerEvents = 'auto';
      field.style.cursor = 'pointer';
      // Add placeholder option
      const placeholderOption = document.createElement('option');
      placeholderOption.value = '';
      placeholderOption.textContent = ' ';
      placeholderOption.disabled = true;
      placeholderOption.selected = true;
      field.appendChild(placeholderOption);
      // Add options from dictionary
      Object.entries(options).forEach(([label, val]) => {
        const option = document.createElement('option');
        option.value = val;
        option.textContent = label;
        field.appendChild(option);
      });
      if (value) {
        field.value = value;
        floatingLabelDiv.classList.add('has-value');
      } else {
        floatingLabelDiv.classList.remove('has-value');
      }
    }

    // Label
    const labelEl = document.createElement('label');
    labelEl.setAttribute('for', id);
    labelEl.textContent = label;

    floatingLabelDiv.appendChild(field);
    floatingLabelDiv.appendChild(labelEl);

    // Floating label effect with enhanced focus handling
    field.addEventListener('focus', () => {
      floatingLabelDiv.classList.add('focused');
    });

    field.addEventListener('blur', () => {
      floatingLabelDiv.classList.remove('focused');
      if (field instanceof HTMLInputElement) {
        if (field.value) {
          floatingLabelDiv.classList.add('has-value');
        } else {
          floatingLabelDiv.classList.remove('has-value');
        }
      } else if (field instanceof HTMLSelectElement) {
        if (field.value) {
          floatingLabelDiv.classList.add('has-value');
        } else {
          floatingLabelDiv.classList.remove('has-value');
        }
      }
    });

    // Add input event listener for real-time value updates
    field.addEventListener('input', () => {
      if (field instanceof HTMLInputElement) {
        if (field.value) {
          floatingLabelDiv.classList.add('has-value');
        } else {
          floatingLabelDiv.classList.remove('has-value');
        }
      } else if (field instanceof HTMLSelectElement) {
        if (field.value) {
          floatingLabelDiv.classList.add('has-value');
        } else {
          floatingLabelDiv.classList.remove('has-value');
        }
      }
    });

    // Add click handler to ensure focus works in debug environments
    field.addEventListener('click', (e) => {
      e.stopPropagation();
      if (!field.matches(':focus')) {
        field.focus();
      }
    });

    // Add mousedown handler to prevent event conflicts
    field.addEventListener('mousedown', (e) => {
      e.stopPropagation();
    });

    return floatingLabelDiv;
  }

  /**
   * Creates a styled browse button with a Codicon folder icon.
   * @param onClick The click handler for the button
   */
  static createBrowseButton(onClick: (ev: MouseEvent) => void): HTMLButtonElement {
    const selectBtn = document.createElement('button');
    selectBtn.type = 'button';
    selectBtn.className = 'browse-btn';
    selectBtn.textContent = '';
    const codicon = document.createElement('span');
    codicon.className = 'codicon codicon-folder';
    codicon.style.fontSize = '16px';
    codicon.style.display = 'block';
    codicon.style.margin = 'auto';
    selectBtn.appendChild(codicon);
    selectBtn.style.height = '38px';
    selectBtn.style.width = '40px';
    selectBtn.style.lineHeight = '30px';
    selectBtn.style.position = 'absolute';
    selectBtn.style.top = '5px';
    selectBtn.style.right = '5px';
    selectBtn.style.zIndex = '';
    selectBtn.style.lineHeight = '28px';
    selectBtn.style.padding = '0';
    selectBtn.style.fontSize = '1rem';
    selectBtn.style.display = 'flex';
    selectBtn.style.alignItems = 'center';
    selectBtn.style.justifyContent = 'center';
    selectBtn.style.boxSizing = 'border-box';
    selectBtn.style.verticalAlign = 'middle';
    selectBtn.style.borderRadius = '5px';
    selectBtn.style.background = 'transparent';
    selectBtn.style.color = 'white';
    selectBtn.style.border = 'none';
    selectBtn.style.marginLeft = '';
    selectBtn.style.transition = 'background 0.15s, color 0.15s';
    selectBtn.style.boxShadow = 'none';
    selectBtn.style.outline = 'none';
    selectBtn.onclick = onClick;
    return selectBtn;
  }

  /**
   * Creates a styled Skip button for use in modals.
   * @param onClick The click handler for the button
   * @param text Optional button text (default: 'Skip')
   */
  static createSecondaryButton(onClick: (ev: MouseEvent) => void, text?: string): HTMLButtonElement {
    const skipBtn = document.createElement('button');
    skipBtn.type = 'button';
    skipBtn.textContent = text || 'Skip';
    skipBtn.className = 'assista-secondary-btn assista-btn-same-size';
    skipBtn.style.width = '200px';
    skipBtn.style.setProperty('padding', '10px 0', 'important');
    skipBtn.style.setProperty('height', 'auto', 'important');
    skipBtn.style.setProperty('font-family', "'Ubuntu Sans', sans-serif", 'important');
    skipBtn.onclick = onClick;
    return skipBtn;
  }

  /**
   * Creates a styled Confirm button for use in modals.
   * @param onClick The click handler for the button
   * @param text Optional button text (default: 'Confirm')
   */
  static createPrimaryButton(onClick: (ev: MouseEvent) => void, text?: string): HTMLButtonElement {
    const confirmBtn = document.createElement('button');
    confirmBtn.type = 'submit';
    confirmBtn.className = 'assista-btn get-started-btn';
    confirmBtn.textContent = text || 'Confirm';
    confirmBtn.style.width = '200px';
    confirmBtn.style.setProperty('padding', '10px 0', 'important');
    confirmBtn.style.setProperty('border', '1px solid #E3B2B3', 'important');
    confirmBtn.style.setProperty('height', 'auto', 'important');
    confirmBtn.style.setProperty('font-family', "'Ubuntu Sans', sans-serif", 'important');
    confirmBtn.style.overflow = 'hidden';
    confirmBtn.style.textOverflow = 'ellipsis';
    confirmBtn.style.whiteSpace = 'nowrap';
    confirmBtn.onclick = onClick;
    return confirmBtn;
  }

  /**
   * Creates a styled back button for use in modals.
   * @param onClick The click handler for the button
   * @param position The position of the back button ('top-left' | 'bottom-right')
   * @param text Optional button text (for bottom-right position, default: 'Skip')
   */
  static createBackButton(onClick: (ev: MouseEvent) => void, position: 'top-left' | 'bottom-right' = 'top-left', text?: string): HTMLButtonElement {
    const backBtn = document.createElement('button');
    backBtn.className = `assista-back-btn-${position}`;
    backBtn.title = position === 'top-left' ? 'Back' : text || 'Skip';

    if (position === 'top-left') {
      // Icon-only button for top-left position
      const backIcon = document.createElement('span');
      backIcon.className = 'codicon codicon-chevron-left';
      backIcon.style.fontSize = '20px';
      backBtn.appendChild(backIcon);
    } else {
      // Text button for bottom-right position
      backBtn.textContent = text || 'Skip';
    }

    backBtn.onclick = onClick;
    return backBtn;
  }

  /**
   * Creates a styled skip button for the bottom-right position.
   * @param onClick The click handler for the button
   * @param text Optional button text (default: 'Skip All')
   */
  static createSkipButton(onClick: (ev: MouseEvent) => void, text?: string): HTMLButtonElement {
    const skipBtn = document.createElement('button');
    skipBtn.className = 'assista-back-btn-bottom-right';
    skipBtn.textContent = text || 'Skip All';
    skipBtn.onclick = onClick;
    return skipBtn;
  }

  /**
   * Creates a styled ASSISTA span with animated gradient effect.
   * @param text Optional text (default: 'ASSISTA')
   * @param fontSize Optional font size (default: '1.3rem')
   */
  static createAssistaSpan(text: string = 'ASSISTA', fontSize: string = '1.3rem'): HTMLSpanElement {

    const assistaSpan = document.createElement('span');
    assistaSpan.textContent = text;
    assistaSpan.className = 'assista-animated-gradient assista-redhat-bold';
    assistaSpan.setAttribute('data-text', text);
    assistaSpan.style.color = '#CFA4A4';
    assistaSpan.style.fontWeight = 'bold';
    assistaSpan.style.fontSize = fontSize;
    assistaSpan.style.letterSpacing = '0.32em';
    assistaSpan.style.fontFamily = 'monospace, monospace';
    assistaSpan.style.textShadow = '0 1px 2px #0006';
    assistaSpan.style.position = 'relative';
    assistaSpan.style.overflow = 'hidden';
    assistaSpan.style.background = '';
    assistaSpan.style.webkitBackgroundClip = '';
    assistaSpan.style.webkitTextFillColor = '';

    // Add random gradient animation properties
    const randomAngle = 90 + Math.floor(Math.random() * 180); // 90-270deg
    const randomDirection = Math.random() > 0.5 ? 'normal' : 'reverse';
    assistaSpan.style.setProperty('--assista-gradient-angle', `${randomAngle}deg`);
    assistaSpan.style.setProperty('--assista-gradient-direction', randomDirection);

    return assistaSpan;
  }

  /**
   * Creates a styled button row container for form buttons.
   * @param buttons Array of button elements to add to the row
   */
  static createButtonRow(buttons: HTMLElement[]): HTMLDivElement {
    const btnRow = document.createElement('div');
    btnRow.style.display = 'flex';
    btnRow.style.justifyContent = 'space-between';
    btnRow.style.marginTop = '1.2rem';
    btnRow.style.width = '350px'; // Match input width
    btnRow.style.gap = '0.7rem'; // Optional, for spacing between buttons
    btnRow.style.alignItems = 'flex-start';

    // Add all buttons to the row
    buttons.forEach(button => {
      btnRow.appendChild(button);
    });

    return btnRow;
  }

  /**
   * Creates a subtitle with typing animation effect.
   * @param text The text to animate
   * @param cursorSize Optional cursor font size (default: '0.98rem')
   * @param className Optional CSS class name (default: 'assista-subtitle')
   * @param cursorColor Optional cursor color (default: '#b7b7b7')
   */
  static createTypingSubtitle(
    text: string,
    cursorSize: string = '0.98rem',
    className: string = 'assista-subtitle',
    cursorColor: string = '#b7b7b7',
  ): HTMLSpanElement {
    // Ensure cursor blink CSS is injected
    this.ensureCursorBlinkStyle();

    const subtitle = document.createElement('span');
    subtitle.className = className;
    subtitle.style.display = 'inline-block';

    // Dedicated text node for subtitle
    const subtitleTextNode = document.createTextNode('');
    subtitle.appendChild(subtitleTextNode);

    // Create a span for the blinking cursor
    const cursor = document.createElement('span');
    cursor.textContent = '|';
    cursor.style.display = 'inline-block';
    cursor.style.marginLeft = '2px';
    cursor.style.color = cursorColor;
    cursor.style.fontWeight = '400';
    cursor.style.fontSize = cursorSize;
    subtitle.appendChild(cursor);

    // Start typing animation
    let subtitleIndex = 0;
    const animateTyping = () => {
      if (subtitleIndex <= text.length) {
        subtitleTextNode.textContent = text.slice(0, subtitleIndex);
        subtitleIndex++;
        // Dynamic speed: random for each char, longer after spaces
        let delay = 40 + Math.random() * 60; // 40-100ms
        if (text[subtitleIndex - 2] === ' ') delay += 120 + Math.random() * 100; // longer after space
        setTimeout(animateTyping, delay);
      } else {
        subtitleTextNode.textContent = text;
        cursor.style.animation = 'assista-blink-cursor 0.7s steps(1) infinite';
      }
    };

    // Start the animation
    animateTyping();

    return subtitle;
  }

  /**
   * Ensures the cursor blink CSS is injected.
   */
  private static ensureCursorBlinkStyle(): void {
    if (!document.getElementById('assista-cursor-blink-style')) {
      const style = document.createElement('style');
      style.id = 'assista-cursor-blink-style';
      style.textContent = `@keyframes assista-blink-cursor { 0% { opacity: 1; } 49% { opacity: 1; } 50% { opacity: 0; } 100% { opacity: 0; } }`;
      document.head.appendChild(style);
    }
  }

  /**
   * Creates a styled input adornment row container for input fields with buttons.
   * @param elements Array of elements to add to the row (typically input field and button)
   */
  static createInputAdornmentRow(elements: HTMLElement[]): HTMLDivElement {
    const inputAdornmentRow = document.createElement('div');
    inputAdornmentRow.style.position = 'relative';
    inputAdornmentRow.style.width = '350px';
    inputAdornmentRow.style.display = 'block';
    inputAdornmentRow.style.alignItems = '';
    inputAdornmentRow.style.margin = '0 auto';
    inputAdornmentRow.style.border = 'none';
    inputAdornmentRow.style.background = 'transparent';
    inputAdornmentRow.style.boxShadow = 'none';

    // Add all elements to the row
    elements.forEach(element => {
      inputAdornmentRow.appendChild(element);
    });

    return inputAdornmentRow;
  }

  /**
   * Creates a styled subtitle element.
   * @param text The text content for the subtitle
   * @param className Optional CSS class name (default: 'assista-subtitle')
   * @param marginTop Optional top margin (default: '10px')
   */
  static createSubtitle(
    text: string,
    className: string = 'assista-subtitle',
    marginTop: string = '10px'
  ): HTMLSpanElement {
    const subtitle = document.createElement('span');
    subtitle.className = className;
    subtitle.style.marginTop = marginTop;
    subtitle.textContent = text;
    subtitle.style.display = 'inline-block';

    return subtitle;
  }

  /**
   * Creates a styled warning div with customizable content.
   * @param warningText The main warning text
   * @param codeText Optional code text to highlight (e.g., filename)
   * @param additionalText Optional additional text after the code
   */
  static createWarningDiv(
    warningText: string,
    codeText?: string,
    additionalText?: string
  ): HTMLDivElement {
    const warningDiv = document.createElement('div');
    warningDiv.style.cssText = `
      background: #181A1F;
      border: 1px solid #666;
      border-radius: 6px;
      padding: 10px;
      color: #999;
      font-size: 13px;
      text-align: center;
      max-width: 400px;
      opacity: 0.8;
    `;

    const warningIcon = document.createElement('span');
    warningIcon.textContent = 'Warning:';
    warningIcon.style.fontWeight = '600';

    const warningTextSpan = document.createElement('span');
    warningTextSpan.textContent = ` ${warningText}`;

    warningDiv.appendChild(warningIcon);
    warningDiv.appendChild(warningTextSpan);

    if (codeText) {
      const codeElement = document.createElement('code');
      codeElement.textContent = codeText;
      warningDiv.appendChild(codeElement);
    }

    if (additionalText) {
      const additionalTextSpan = document.createElement('span');
      additionalTextSpan.textContent = additionalText;
      warningDiv.appendChild(additionalTextSpan);
    }

    return warningDiv;
  }

  static createGlassRadioGroup(plans: PlanOption[]): HTMLDivElement {
    // Mapping for glider styles based on color
    const gliderStyles: Record<string, { gradient: string; shadow: string }> = {
      silver: {
        gradient: "linear-gradient(135deg, #c0c0c055, #e0e0e0)",
        shadow: "0 0 18px rgba(192,192,192,0.5), 0 0 10px rgba(255,255,255,0.4) inset",
      },
      gold: {
        gradient: "linear-gradient(135deg, #ffd70055, #ffcc00)",
        shadow: "0 0 18px rgba(255,215,0,0.5), 0 0 10px rgba(255,235,150,0.4) inset",
      },
      platinum: {
        gradient: "linear-gradient(135deg, #d0e7ff55, #a0d8ff)",
        shadow: "0 0 18px rgba(160,216,255,0.5), 0 0 10px rgba(200,240,255,0.4) inset",
      },
      rosegold: {
        gradient: "linear-gradient(135deg, #bc848755, #bc8487)",
        shadow: "0 0 18px rgba(188,132,135,0.5), 0 0 10px rgba(188,132,135,0.4) inset",
      },
    };

    const container = document.createElement("div");
    container.className = "assista-glider-selection-radio-group";

    // Key fixes for responsive behavior
    container.style.display = "flex";
    container.style.width = "100%";
    container.style.maxWidth = "100%"; // Prevent overflow
    container.style.minWidth = "0"; // Allow shrinking below content size
    container.style.flexWrap = "nowrap";
    container.style.position = "relative";
    container.style.borderRadius = "1rem";
    container.style.overflow = "hidden";
    container.style.backdropFilter = "blur(12px)";
    container.style.background = "rgba(255,255,255,0.06)";
    container.style.boxShadow =
      "inset 1px 1px 4px rgba(255,255,255,0.2), inset -1px -1px 6px rgba(0,0,0,0.3), 0 4px 12px rgba(0,0,0,0.15)";

    const glider = document.createElement("div");
    glider.className = "assista-glider-selection-glider";
    glider.style.position = "absolute";
    glider.style.top = "0";
    glider.style.bottom = "0";
    glider.style.width = `calc(100% / ${plans.length})`;
    glider.style.borderRadius = "1rem";
    glider.style.zIndex = "1";
    glider.style.transition =
      "transform 0.5s cubic-bezier(0.37, 1.95, 0.66, 0.56), background 0.4s ease-in-out, box-shadow 0.4s ease-in-out";

    plans.forEach((plan, index) => {
      const input = document.createElement("input");
      input.type = "radio";
      input.name = "plan";
      input.value = plan.value;
      input.id = `assista-glider-selection-${plan.value}`;
      input.style.display = "none"; // Ensure inputs are hidden
      if (index === 0) input.checked = true;

      const label = document.createElement("label");
      label.htmlFor = input.id;
      label.textContent = plan.label;

      // Key fixes for label responsiveness
      label.style.display = "flex";
      label.style.alignItems = "center";
      label.style.justifyContent = "center";
      label.style.minWidth = "0"; // Allow shrinking below content
      label.style.fontSize = "clamp(12px, 2vw, 14px)"; // Responsive font size
      label.style.padding = "0.8rem clamp(0.5rem, 2vw, 1.6rem)"; // Responsive padding
      label.style.cursor = "pointer";
      label.style.fontWeight = "600";
      label.style.letterSpacing = "0.3px";
      label.style.position = "relative";
      label.style.zIndex = "2";
      label.style.flex = "1 1 0"; // Equal flex basis, allow shrinking
      label.style.transition = "color 0.3s ease-in-out";
      label.style.whiteSpace = "nowrap"; // Prevent text wrapping
      label.style.overflow = "hidden"; // Hide overflow
      label.style.textOverflow = "ellipsis"; // Show ellipsis for long text
      label.style.color = index === 0 ? "#fff" : "#e5e5e5";

      // Update hover events to handle initial state correctly
      label.addEventListener("mouseenter", () => {
        label.style.color = "#fff";
      });

      label.addEventListener("mouseleave", () => {
        label.style.color = input.checked ? "#fff" : "#e5e5e5";
      });

      container.appendChild(input);
      container.appendChild(label);

      // Move glider when checked
      input.addEventListener("change", () => {
        if (input.checked) {
          glider.style.transform = `translateX(${index * 100}%)`;
          const style = gliderStyles[plan.color];
          glider.style.background = style.gradient;
          glider.style.boxShadow = style.shadow;

          // Update all label colors
          const allLabels = container.querySelectorAll('label');
          allLabels.forEach((lbl, idx) => {
            const labelElement = lbl as HTMLLabelElement;
            labelElement.style.color = idx === index ? "#fff" : "#e5e5e5";
          });
        }
      });
    });

    // Initialize glider to first plan
    const firstStyle = gliderStyles[plans[0].color];
    glider.style.background = firstStyle.gradient;
    glider.style.boxShadow = firstStyle.shadow;

    container.appendChild(glider);
    return container;
  }

}
