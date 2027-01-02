# @no-error: the mode is a local choice between two, with no request, load or input of its own that can fail: a broken saved plan starting dynamic is route-plan-store.test.ts's, the mode shared with the game mod is device-sync.feature's
@no-error
Feature: Route modes
  As a player following a shopping route
  I want to choose between a route that is planned again as I move and one that keeps its order
  So that I either always take the shortest way or follow the order I planned

  # ADR-050. Dynamic (the default) plans the open stops again from where I
  # am, after the steps a flip or trade chain put first; static keeps the
  # order it had when I chose it, until I re-plan it. The game mod orders
  # the stops the same way (device-sync.feature shares the mode with it).
  # The cart holds the Enchanted Items Shop at (50, 50), near spawn, and the
  # Far Overworld Shop at (800, 400).

  Background:
    Given the app is loaded with shops in overworld and nether
    And I clear the cart and add the far shop first then the near shop

  @route @route-mode
  Scenario: A dynamic route starts at the stop nearest to me
    When I navigate as "TestPlayer" from (790, 400)
    Then the navigation should lead to the "Iron ingot" trade

  @route @route-mode
  Scenario: A static route keeps its order as I move
    Given the Route tab lists "Diamond sword" first
    When I set the route to static
    And I navigate as "TestPlayer" from (790, 400)
    Then the navigation should lead to the "Diamond sword" trade
    When I stop navigation
    Then the Route tab lists "Diamond sword" first

  @route @route-mode
  Scenario: Re-planning a static route makes it the shortest from where I am, and keeps that
    Given I set the route to static
    And I navigate as "TestPlayer" from (790, 400)
    And I stop navigation
    When I re-plan the route
    Then the Route tab lists "Iron ingot" first
    And the route should be static
    When I navigate as "TestPlayer" from (60, 50)
    Then the navigation should lead to the "Iron ingot" trade

  @route @route-mode
  Scenario: Going back to dynamic plans the route from where I am again
    Given I set the route to static
    And I navigate as "TestPlayer" from (790, 400)
    And I stop navigation
    When I set the route to dynamic
    And I navigate as "TestPlayer" from (790, 400)
    Then the navigation should lead to the "Iron ingot" trade

  @route @route-mode @keyboard
  Scenario: The arrow keys switch the mode
    When I press "ArrowRight" on the route's mode
    Then the route should be static
    When I press "ArrowLeft" on the route's mode
    Then the route should be dynamic

  # Dynamic would lead to the Iron ingot, near me: only the tapped static mode keeps the Diamond sword first
  @route @route-mode @touch
  Scenario: On a touch screen a tap chooses the static route, on buttons made for a finger
    When I tap the cart button
    And I tap the "Route" tab of the cart
    Then the Route tab lists "Diamond sword" first
    And the route's mode buttons should be at least 44 pixels tall
    When I tap "Static" in the route's mode
    Then the route should be static
    When I navigate as "TestPlayer" from (790, 400)
    Then the navigation should lead to the "Diamond sword" trade

  # A flip's steps keep their trade order even in a dynamic route: the iron
  # bought at the Iron Mine (0, 0) is what the Smithy (300, 0) pays for
  @route @route-mode @flips
  Scenario: A flip's steps come first, even when another stop is nearer
    Given the app is loaded with a flip and a bakery past the Smithy
    And I add the flip to the cart from the Opportunities dialog
    And I add the "Bread" trade to the cart
    When I navigate as "TestPlayer" from (600, 0)
    Then the navigation should lead to the "Iron ingot" trade
    When I stop navigation
    Then the Route tab says stops 1 to 2 come first, in trade order
