import * as React from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  LayoutRectangle,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';

const WINDOW_WIDTH = Dimensions.get('window').width;

const logEnabled = false;

type SkeletonPlaceholderProps = {
  /**
   * Determines component's children.
   */
  children: JSX.Element;
  /**
   * Determines the color of placeholder.
   */
  backgroundColor?: string;
  /**
   * Determines the highlight color of placeholder.
   */
  highlightColor?: string;
  /**
   * Determines the animation speed in milliseconds. Use 0 to disable animation
   */
  speed?: number;
  /**
   * Determines the animation direction, left or right
   */
  direction?: 'left' | 'right';
  /**
   * Determines if Skeleton should show placeholders or its children.
   */
  enabled?: boolean;
  /**
   * Determines default border radius for placeholders from both SkeletonPlaceholder.Item and generated from children.
   */
  borderRadius?: number;
  angle?: number;
  /**
   * Determines width of the highlighted area
   */
  shimmerWidth?: number;
};

type SkeletonPlaceholderItemProps = ViewStyle & {
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
};

const SkeletonPlaceholder: React.FC<SkeletonPlaceholderProps> & {
  Item: React.FC<SkeletonPlaceholderItemProps>;
} = ({
  children,
  enabled = true,
  backgroundColor = '#E1E9EE',
  highlightColor = '#F2F8FC',
  speed = 800,
  direction = 'right',
  borderRadius,
  shimmerWidth,
}) => {
  const [layout, setLayout] = React.useState<LayoutRectangle>();
  const animatedValueRef = React.useRef(new Animated.Value(0));
  const isAnimationReady = Boolean(speed && layout?.width && layout?.height);

  React.useEffect(() => {
    if (!isAnimationReady) return;

    const loop = Animated.loop(
      Animated.timing(animatedValueRef.current, {
        toValue: 1,
        duration: speed,
        easing: Easing.ease,
        useNativeDriver: true,
      }),
    );
    loop.start();
    return () => loop.stop();
  }, [isAnimationReady, speed]);

  const rootRef = React.useRef<View>(null);

  const animatedGradientStyle = React.useMemo(() => {
    const animationWidth = WINDOW_WIDTH + (shimmerWidth ?? 0);
    return {
      transform: [
        {
          translateX: animatedValueRef.current.interpolate({
            inputRange: [0, 1],
            outputRange:
              direction === 'right'
                ? [-animationWidth, animationWidth]
                : [animationWidth, -animationWidth],
          }),
        },
      ],
    };
  }, [direction, WINDOW_WIDTH, shimmerWidth]);

  const placeholders = React.useMemo(() => {
    if (!enabled) return null;

    return (
      <View style={styles.placeholderContainer}>
        {transformToPlaceholder(children, backgroundColor, borderRadius)}
      </View>
    );
  }, [backgroundColor, children, borderRadius, enabled]);

  const transparentColor = React.useMemo(
    () => getTransparentColor(highlightColor.replace(/ /g, '')),
    [highlightColor],
  );

  // Use the highlight color with zero alpha (instead of `transparent`) so the
  // gradient fades smoothly without a grey band on every platform.
  const gradientStyle = React.useMemo(
    () => getGradientStyle(shimmerWidth, [transparentColor, highlightColor, transparentColor]),
    [shimmerWidth, transparentColor, highlightColor],
  );

  const shimmerContext = React.useMemo<ShimmerContextValue>(
    () => ({
      rootRef,
      rootWidth: layout?.width ?? 0,
      animatedStyle: isAnimationReady ? animatedGradientStyle : null,
      gradientStyle,
    }),
    [layout?.width, isAnimationReady, animatedGradientStyle, gradientStyle],
  );

  if (!enabled || !placeholders) return children;

  return (
    <ShimmerContext.Provider value={shimmerContext}>
      <View ref={rootRef} onLayout={(event) => setLayout(event.nativeEvent.layout)}>
        {placeholders}
      </View>
    </ShimmerContext.Provider>
  );
};

type ShimmerContextValue = {
  rootRef: React.RefObject<View>;
  rootWidth: number;
  animatedStyle: object | null;
  gradientStyle: ViewStyle;
};

const ShimmerContext = React.createContext<ShimmerContextValue | null>(null);

/**
 * A single placeholder block. It clips its own copy of the shimmer (overflow: hidden) and shifts
 * that copy by its x offset from the skeleton root, so all blocks show one continuous sweep —
 * the same effect a mask over the whole skeleton would give, without a native masking library.
 */
const PlaceholderBlock: React.FC<{style: StyleProp<ViewStyle>}> = ({style}) => {
  const ctx = React.useContext(ShimmerContext);
  const ref = React.useRef<View>(null);
  const [offsetX, setOffsetX] = React.useState<number>();

  const measure = React.useCallback(() => {
    const root = ctx?.rootRef.current;
    const node = ref.current;
    if (!root || !node) return;
    node.measureLayout(
      root as any,
      (x: number) => setOffsetX(x),
      () => {},
    );
  }, [ctx?.rootRef]);

  // Re-measure when the root resizes, since a parent can move without this block's own layout changing.
  React.useEffect(measure, [measure, ctx?.rootWidth]);

  const showShimmer = Boolean(ctx?.animatedStyle && ctx.rootWidth && offsetX !== undefined);

  return (
    <View ref={ref} style={style} onLayout={measure}>
      {showShimmer && ctx && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.shimmerTrack,
            {left: -(offsetX as number), width: ctx.rootWidth},
            ctx.animatedStyle,
          ]}>
          <View style={ctx.gradientStyle} />
        </Animated.View>
      )}
    </View>
  );
};

SkeletonPlaceholder.Item = (props) => <View style={getItemStyle(props)}>{props.children}</View>;
SkeletonPlaceholder.Item.displayName = 'SkeletonPlaceholderItem';

// Native CSS gradient (React Native New Architecture, 0.76+). Both keys are set so it works on
// versions that only support the `experimental_` prefix and on versions where it is stable.
const getGradientStyle = (width: number | undefined, colors: string[]): ViewStyle => {
  const gradient = `linear-gradient(90deg, ${colors.join(', ')})`;
  return {
    ...StyleSheet.absoluteFillObject,
    width,
    experimental_backgroundImage: gradient,
    backgroundImage: gradient,
  } as ViewStyle;
};

const getItemStyle = ({
  children: _,
  style,
  ...styleFromProps
}: React.PropsWithChildren<SkeletonPlaceholderItemProps>) => {
  return style ? [style, styleFromProps] : styleFromProps;
};

const transformToPlaceholder = (
  rootElement: JSX.Element | JSX.Element[] | null,
  backgroundColor: string | undefined,
  radius: number | undefined,
) => {
  if (!rootElement) return null;

  return React.Children.map(rootElement, (element: JSX.Element | null, index: number) => {
    if (!element) return null;

    if (element.type === React.Fragment)
      return <>{transformToPlaceholder(element.props?.children, backgroundColor, radius)}</>;

    const isPlaceholder =
      !element.props?.children ||
      typeof element.props.children === 'string' ||
      (Array.isArray(element.props.children) &&
        element.props.children.every((x: any) => x == null || typeof x === 'string'));
    const props = element.props;
    const style =
      element.type?.displayName === SkeletonPlaceholder.Item.displayName
        ? getItemStyle(element.props)
        : element.props.style;

    const borderRadius = props?.borderRadius ?? style?.borderRadius ?? radius;
    const width = props?.width ?? style?.width;
    const height =
      props?.height ??
      style?.height ??
      props?.lineHeight ??
      style?.lineHeight ??
      props?.fontSize ??
      style?.fontSize;

    const finalStyle = [
      style,
      isPlaceholder ? [styles.placeholder, {backgroundColor}] : styles.placeholderContainer,
      {
        height,
        width,
        borderRadius,
      },
    ];

    logEnabled &&
      console.log(isPlaceholder ? '[skeleton] placeholder' : '[skeleton] container', {
        element,
      });

    if (isPlaceholder) return <PlaceholderBlock key={index} style={finalStyle} />;

    return (
      <View
        key={index}
        style={finalStyle}
        children={transformToPlaceholder(element.props.children, backgroundColor, borderRadius)}
      />
    );
  });
};

const styles = StyleSheet.create({
  placeholderContainer: {
    backgroundColor: 'transparent',
  },
  placeholder: {
    overflow: 'hidden',
  },
  shimmerTrack: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
  },
});

export default SkeletonPlaceholder;

const getColorType = (color: string) => {
  if (
    new RegExp(
      /^rgba\((0|255|25[0-4]|2[0-4]\d|1\d\d|0?\d?\d),(0|255|25[0-4]|2[0-4]\d|1\d\d|0?\d?\d),(0|255|25[0-4]|2[0-4]\d|1\d\d|0?\d?\d),(0|0?\.\d|1(\.0)?)\)$/,
    ).test(color)
  ) {
    return 'rgba';
  }
  if (
    new RegExp(
      /^rgb\((0|255|25[0-4]|2[0-4]\d|1\d\d|0?\d?\d),(0|255|25[0-4]|2[0-4]\d|1\d\d|0?\d?\d),(0|255|25[0-4]|2[0-4]\d|1\d\d|0?\d?\d)\)$/,
    ).test(color)
  ) {
    return 'rgb';
  }

  if (new RegExp(/^#?([a-f\d]{3,4}|[a-f\d]{6}|[a-f\d]{8})$/i).test(color)) {
    return 'hex';
  }

  throw `The provided color ${color} is not a valid (hex | rgb | rgba) color`;
};

const getTransparentColor = (color: string) => {
  const type = getColorType(color);

  if (type === 'hex') {
    if (color.length < 6) {
      return color.substring(0, 4) + '0';
    }
    return color.substring(0, 7) + '00';
  }
  //@ts-ignore
  const [r, g, b] = color.match(/\d+/g);
  return `rgba(${r},${g},${b},0)`;
};
