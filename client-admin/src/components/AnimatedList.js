import React, { Children, Component, createRef } from 'react';

const listMotion = { duration: 255, easing: 'cubic-bezier(.22, .7, .25, 1)' };
export const listExitDuration = 440;
export const prefersReducedMotion = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export default class AnimatedList extends Component {
  list = createRef();

  getSnapshotBeforeUpdate(previousProps) {
    const list = this.list.current;
    if (!list?.animate || prefersReducedMotion()) return null;

    const before = Children.toArray(previousProps.children);
    const after = Children.toArray(this.props.children);
    if (before.length === after.length && before.every((child, index) => child.key === after[index].key)) return null;

    return {
      height: list.parentElement.getBoundingClientRect().height,
      positions: new Map(Array.from(list.children, item => [item, item.getBoundingClientRect()]))
    };
  }

  componentDidUpdate(previousProps, previousState, previousLayout) {
    if (!previousLayout) return;
    const list = this.list.current;
    const viewport = list.parentElement;
    const retainedItems = Array.from(list.children).filter(item => previousLayout.positions.has(item));

    this.heightAnimation?.cancel();
    for (const item of retainedItems) {
      item.getAnimations().find(animation => animation.id === 'list-item-move')?.cancel();
    }

    const height = viewport.getBoundingClientRect().height;
    const movements = retainedItems.map(item => {
      const previous = previousLayout.positions.get(item);
      const current = item.getBoundingClientRect();
      return { item, x: previous.left - current.left, y: previous.top - current.top };
    });

    if (Math.abs(height - previousLayout.height) > 1) {
      this.heightAnimation = viewport.animate(
        { height: [`${previousLayout.height}px`, `${height}px`] },
        listMotion
      );
    }

    for (const { item, x, y } of movements) {
      if (Math.abs(x) > 1 || Math.abs(y) > 1) {
        item.animate({ translate: [`${x}px ${y}px`, '0px 0px'] }, listMotion).id = 'list-item-move';
      }
    }
  }

  componentWillUnmount() {
    this.heightAnimation?.cancel();
  }

  render() {
    const { as: List = 'div', className, children } = this.props;
    return (
      <div className="animated-list-viewport" style={{ '--list-exit-duration': `${listExitDuration}ms` }}>
        <List ref={this.list} className={className}>{children}</List>
      </div>
    );
  }
}
